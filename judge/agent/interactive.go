package main

// Interactive problems (PLAN.md section 7.1). The submission and the interactor run at the same
// time in two boxes. The agent sits between them: everything one writes goes through the agent
// to the other, so the agent can keep a transcript, count output, and notice when nothing has
// moved for a while.
//
//	submission stdout -> agent -> interactor stdin
//	interactor stdout -> agent -> submission stdin

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

const (
	interactorTimeMs   = 10_000
	interactorMemoryMb = 1024
	// The smallest idle limit. A submission that waits this long with nothing moving either way
	// is stuck, usually on output it never flushed.
	minIdleMs = 2000
)

// idleLimit is how long both directions can stay quiet before the agent ends the run. Longer
// than the CPU limit, so a submission still computing is caught by the time limit instead.
func idleLimit(limitMs int) int {
	if ms := limitMs + 1000; ms > minIdleMs {
		return ms
	}
	return minIdleMs
}

// transcript records an exchange up to a byte cap.
type transcript struct {
	mu        sync.Mutex
	chunks    []Chunk
	size      int
	max       int
	truncated bool
}

func (t *transcript) add(from string, b []byte) {
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.size >= t.max {
		t.truncated = true
		return
	}
	if room := t.max - t.size; len(b) > room {
		b = b[:room]
		t.truncated = true
	}
	t.size += len(b)
	// Join with the last chunk when the same side keeps writing.
	if n := len(t.chunks); n > 0 && t.chunks[n-1].From == from {
		t.chunks[n-1].Text += string(b)
		return
	}
	t.chunks = append(t.chunks, Chunk{From: from, Text: string(b)})
}

// relay copies one direction of the exchange. It returns when the source closes. When the
// destination stops reading, it keeps draining the source so the writer never blocks.
type relay struct {
	from    string
	src     *os.File
	dst     *os.File
	log     *transcript
	last    *atomic.Int64
	limit   int64 // bytes, 0 for no limit
	written atomic.Int64
	over    atomic.Bool
	// Called once when the limit is passed.
	onOver func()
}

func (r *relay) run() {
	defer r.dst.Close()
	buf := make([]byte, 32*1024)
	dstOpen := true
	for {
		n, err := r.src.Read(buf)
		if n > 0 {
			r.last.Store(time.Now().UnixMilli())
			total := r.written.Add(int64(n))
			if r.limit > 0 && total > r.limit {
				if !r.over.Swap(true) && r.onOver != nil {
					r.onOver()
				}
				return
			}
			r.log.add(r.from, buf[:n])
			if dstOpen {
				if _, werr := r.dst.Write(buf[:n]); werr != nil {
					dstOpen = false
				}
			}
		}
		if err != nil {
			return
		}
	}
}

type pipePair struct{ r, w *os.File }

func newPipes(n int) ([]pipePair, error) {
	out := make([]pipePair, 0, n)
	for i := 0; i < n; i++ {
		r, w, err := os.Pipe()
		if err != nil {
			for _, p := range out {
				p.r.Close()
				p.w.Close()
			}
			return nil, err
		}
		out = append(out, pipePair{r, w})
	}
	return out, nil
}

type exited struct {
	meta Meta
	err  error
	at   time.Time
}

func waitFor(p Proc) <-chan exited {
	ch := make(chan exited, 1)
	go func() {
		m, err := p.Wait()
		ch <- exited{m, err, time.Now()}
	}()
	return ch
}

func (j *Judge) runInteractive(jb job, t TestRef, limitMs int, failingOnly bool) (testRun, error) {
	sub := jb.sub
	dir, err := j.SB.Init(submissionBox)
	if err != nil {
		return testRun{}, err
	}
	defer j.SB.Cleanup(submissionBox)
	uid, gid := j.SB.Owner(submissionBox)
	if err := copyDir(jb.snapshot, dir, uid, gid); err != nil {
		return testRun{}, err
	}
	hdir, feedback, err := j.helperBox(jb.interactorDir)
	if err != nil {
		return testRun{}, err
	}
	defer j.SB.Cleanup(helperBox)

	// 0: submission stdout, 1: interactor stdin, 2: interactor stdout, 3: submission stdin.
	p, err := newPipes(4)
	if err != nil {
		return testRun{}, err
	}
	closeAll := func() {
		for _, x := range p {
			x.r.Close()
			x.w.Close()
		}
	}

	subWall := wallTime(limitMs)
	answer := t.AnswerHash
	if answer == "" {
		answer = emptyFile
	}
	if err := j.ensureEmptyFile(); err != nil {
		closeAll()
		return testRun{}, err
	}
	subProc, err := j.SB.Start(RunSpec{
		Box:       submissionBox,
		Argv:      expand(sub.RunCmd, jb.limits.BaseMemoryMb),
		Stderr:    "err.txt",
		TimeMs:    limitMs,
		ExtraMs:   extraTime(limitMs),
		WallMs:    subWall,
		MemoryKb:  jb.limits.MemoryMb * 1024,
		FsizeKb:   jb.limits.OutputKb,
		Processes: sub.MaxProcesses,
	}, p[3].r, p[0].w)
	if err != nil {
		closeAll()
		return testRun{}, err
	}
	intProc, err := j.SB.Start(RunSpec{
		Box: helperBox,
		Argv: append(expand(jb.interactor.RunCmd, interactorMemoryMb),
			j.Files.InBox(t.InputHash), j.Files.InBox(answer), "feedback/"),
		Stderr:    "interactor.txt",
		TimeMs:    interactorTimeMs,
		ExtraMs:   1000,
		WallMs:    subWall + 2000,
		MemoryKb:  interactorMemoryMb * 1024,
		FsizeKb:   64 * 1024,
		Processes: jb.interactor.MaxProcesses,
	}, p[1].r, p[2].w)
	if err != nil {
		// The submission is running with nobody to talk to. Closing everything ends it.
		closeAll()
		subProc.Wait()
		return testRun{}, err
	}
	// The boxes hold their own ends now.
	p[0].w.Close()
	p[1].r.Close()
	p[2].w.Close()
	p[3].r.Close()

	var last atomic.Int64
	last.Store(time.Now().UnixMilli())
	log := &transcript{max: jb.keepOutput}
	var stopOnce sync.Once
	// Ending the exchange: both programs see their input close and their output fail.
	stop := func() {
		stopOnce.Do(func() {
			p[0].r.Close()
			p[2].r.Close()
		})
	}
	// When the agent cut the submission off for too much output. The interactor sees its input end
	// after that and may reject the answer, but the output limit is what ended the exchange.
	var cutAt atomic.Int64
	fromSub := &relay{from: "s", src: p[0].r, dst: p[1].w, log: log, last: &last,
		limit: int64(jb.limits.OutputKb) * 1024, onOver: func() {
			cutAt.Store(time.Now().UnixNano())
			stop()
		}}
	fromInt := &relay{from: "i", src: p[2].r, dst: p[3].w, log: log, last: &last}
	var relays sync.WaitGroup
	relays.Add(2)
	go func() { fromSub.run(); relays.Done() }()
	go func() { fromInt.run(); relays.Done() }()

	subDone, intDone := waitFor(subProc), waitFor(intProc)
	var se, ie *exited
	idle := false
	idleMs := int64(idleLimit(limitMs))
	tick := time.NewTicker(100 * time.Millisecond)
	defer tick.Stop()
	for se == nil || ie == nil {
		select {
		case e := <-subDone:
			se = &e
		case e := <-intDone:
			ie = &e
		case <-tick.C:
			if se == nil && ie == nil && time.Now().UnixMilli()-last.Load() > idleMs {
				idle = true
				stop()
			}
		}
	}
	stop()
	relays.Wait()
	if se.err != nil {
		return testRun{}, se.err
	}
	if ie.err != nil {
		return testRun{}, ie.err
	}

	m, im := se.meta, ie.meta
	stderr := readHead(filepath.Join(dir, "err.txt"), stderrFailing)
	written := fromSub.written.Load()
	r := testRun{TestResult: TestResult{
		Ord: t.Ord, TimeMs: m.TimeMs, WallMs: m.WallMs, MemoryKb: m.MemoryKb,
		ExitCode: m.ExitCode, Signal: m.Signal, OutputBytes: written,
	}}
	subVerdict, subMsg := ClassifyRun(m, limitMs, jb.limits.OutputKb, written, stderr)
	if fromSub.over.Load() {
		subVerdict, subMsg = "OLE", ""
	}
	if idle && (subVerdict == "" || subVerdict == "TLE" || subVerdict == "RE") && m.TimeMs <= limitMs {
		subVerdict = "TLE"
		subMsg = fmt.Sprintf("Idle limit: nothing was read or written for %.1f s. Did you flush your output?", float64(idleMs)/1000)
	}
	if subVerdict == "TLE" && !idle {
		r.nearLimit = NearLimit(m, limitMs)
	}
	feedbackMsg := strings.TrimSpace(string(readHead(filepath.Join(feedback, "judgemessage.txt"), 2048)))
	intOut := strings.TrimSpace(string(readHead(filepath.Join(hdir, "interactor.txt"), 2048)))
	cutOff := fromSub.over.Load() && cutAt.Load() <= ie.at.UnixNano()
	if (idle && subVerdict == "TLE") || cutOff {
		// The agent ended the exchange, so whatever the interactor said after that doesn't count.
		r.Verdict, r.Message = subVerdict, subMsg
	} else {
		r.Verdict, r.Message = interactiveVerdict(subVerdict, subMsg, se.at.Before(ie.at), m, im, feedbackMsg, intOut)
	}
	if t.AnswerHash == "" && r.Verdict == "AC" {
		// Custom input has no answer to judge against, only a transcript to show.
		r.Verdict, r.Message = "", feedbackMsg
	}

	if r.Verdict == "AC" && failingOnly {
		r.Stderr = string(cut(stderr, stderrPassing))
	} else {
		r.Stderr = string(stderr)
		log.mu.Lock()
		r.Transcript, r.TranscriptTruncated = log.chunks, log.truncated
		log.mu.Unlock()
	}
	return r, nil
}

// interactiveVerdict combines the two programs' results. The interactor's exit code gives the
// answer (42 accepts, 43 rejects), but whoever stopped first decides: a submission that crashes
// before the interactor rejects it gets its own verdict, and one that dies of a closed pipe after
// the interactor rejected it gets Wrong Answer. Anything else from the interactor is our problem.
func interactiveVerdict(subVerdict, subMsg string, subFirst bool, m, im Meta, feedback, intOut string) (string, string) {
	if m.Status == "XX" {
		return "JE", "The sandbox failed: " + m.Message
	}
	if im.Status == "XX" {
		return "JE", "The sandbox failed running the interactor: " + im.Message
	}
	clean := im.Status == "" || im.Status == "RE"
	switch {
	case clean && im.ExitCode == 42:
		if subVerdict != "" {
			return subVerdict, subMsg
		}
		return "AC", feedback
	case clean && im.ExitCode == 43:
		if subFirst && subVerdict != "" {
			return subVerdict, subMsg
		}
		return "WA", feedback
	}
	// The interactor timed out waiting on a submission that was over its own limits.
	if im.Status == "TO" && (subVerdict == "TLE" || subVerdict == "MLE" || subVerdict == "OLE") {
		return subVerdict, subMsg
	}
	return "JE", fmt.Sprintf("The interactor failed (status %q, exit code %d): %s %s", im.Status, im.ExitCode, feedback, intOut)
}

// helperBox prepares the helper box with a compiled program and an empty feedback directory.
func (j *Judge) helperBox(programDir string) (dir, feedback string, err error) {
	dir, err = j.SB.Init(helperBox)
	if err != nil {
		return "", "", err
	}
	uid, gid := j.SB.Owner(helperBox)
	if err := copyDir(programDir, dir, uid, gid); err != nil {
		return "", "", err
	}
	os.Remove(filepath.Join(dir, ".ok"))
	feedback = filepath.Join(dir, "feedback")
	if err := os.Mkdir(feedback, 0o755); err != nil {
		return "", "", err
	}
	if err := chown(feedback, uid, gid); err != nil {
		return "", "", err
	}
	return dir, feedback, nil
}

// emptyFile is the SHA-256 of nothing: the answer file for runs that have none.
const emptyFile = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"

func (j *Judge) ensureEmptyFile() error {
	if j.Files.Has(emptyFile) {
		return nil
	}
	return j.Files.Put(emptyFile, strings.NewReader(""))
}
