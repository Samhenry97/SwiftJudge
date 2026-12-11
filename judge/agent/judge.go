package main

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

const (
	submissionBox = 0
	// Checkers compile and run here, so they never see the submission's box.
	helperBox = 1

	compileTimeMs   = 60_000
	compileWallMs   = 120_000
	compileMemoryMb = 2048
	compileProcs    = 256
	compileFsizeKb  = 256 * 1024
	compileOutput   = 64 * 1024

	checkerTimeMs   = 10_000
	checkerMemoryMb = 1024

	stderrFailing = 8 * 1024
	stderrPassing = 1024
)

// Judge runs one submission at a time. The HTTP handler holds a lock around it.
type Judge struct {
	SB    Sandbox
	Files *Files
	// Scratch space for compiled programs, outside any box.
	WorkDir string
	// Compiled checkers, kept between submissions.
	ProgramsDir string
	// Now is time.Now, swappable in tests.
	Now func() time.Time
}

func (j *Judge) now() time.Time {
	if j.Now != nil {
		return j.Now()
	}
	return time.Now()
}

// neededFiles lists every cached file a job reads.
func neededFiles(req JudgeRequest) []string {
	var out []string
	for _, t := range req.Tests {
		out = append(out, t.InputHash, t.AnswerHash)
	}
	return append(out, programFiles(&req.Submission, req.Checker, req.Interactor)...)
}

// programFiles lists the cached files programs read: sources given by hash, and helper files.
func programFiles(programs ...*Program) []string {
	var out []string
	for _, p := range programs {
		if p == nil {
			continue
		}
		if p.Source == "" && p.SourceHash != "" {
			out = append(out, p.SourceHash)
		}
		for _, f := range p.ExtraFiles {
			out = append(out, f.Hash)
		}
	}
	return out
}

func judgeError(msg string) JudgeResponse {
	return JudgeResponse{Verdict: "JE", JudgeMessage: msg, Tests: []TestResult{}}
}

func (j *Judge) Run(req JudgeRequest) JudgeResponse {
	return j.RunWithProgress(req, nil)
}

// RunWithProgress judges like Run and reports each step to `progress` as it happens, so the
// site can show judging live. `progress` may be nil.
func (j *Judge) RunWithProgress(req JudgeRequest, progress func(ProgressEvent)) JudgeResponse {
	report := func(e ProgressEvent) {
		if progress != nil {
			progress(e)
		}
	}
	switch req.Kind {
	case "", "standard", "testbox", "interactive":
	default:
		return judgeError("This judge can't run " + req.Kind + " problems.")
	}
	if req.Kind == "interactive" && req.Interactor == nil {
		return judgeError("The problem is interactive but has no interactor.")
	}
	if missing := j.Files.Missing(neededFiles(req)); len(missing) > 0 {
		return JudgeResponse{Missing: missing, Tests: []TestResult{}}
	}
	j.Files.Pin(neededFiles(req))
	defer j.Files.Pin(nil)

	sub := req.Submission
	snapshot := filepath.Join(j.WorkDir, "submission")
	defer os.RemoveAll(snapshot)
	compile, err := j.compile(sub, req.Limits.BaseMemoryMb, submissionBox, snapshot)
	if err != nil {
		return judgeError(err.Error())
	}
	res := JudgeResponse{Compile: compile, Tests: []TestResult{}}
	if !compile.OK {
		res.Verdict = "CE"
		return res
	}

	jb := job{sub: sub, limits: req.Limits, comparison: req.Comparison, snapshot: snapshot,
		keepOutput: req.KeepOutputBytes, checker: req.Checker, interactor: req.Interactor}
	if req.Kind != "interactive" {
		jb.interactor = nil
	}
	if err := j.prepareHelpers(&jb); err != nil {
		return judgeError(err.Error())
	}
	report(ProgressEvent{Event: "compiled"})

	limit := req.Limits.TimeMs
	total := req.Limits.TimeMode == "total"
	budgetMs := limit
	sumLimits := limit
	if !total {
		sumLimits = limit * len(req.Tests)
	}
	// PLAN.md section 4.1: one slow program can't hold a slot for minutes.
	capMs := 3*sumLimits + 5000
	if capMs < 15_000 {
		capMs = 15_000
	}
	started := j.now()
	usedMs := 0
	var holds []bool

	for _, t := range req.Tests {
		elapsed := int(j.now().Sub(started).Milliseconds())
		if elapsed > capMs {
			res.Tests = append(res.Tests, TestResult{Ord: t.Ord, Verdict: "TLE", Skipped: true,
				Message: "Not run: the submission used up its total judging time."})
			holds = append(holds, false)
			continue
		}
		testLimit := limit
		if total {
			testLimit = budgetMs - usedMs
			if testLimit <= 0 {
				res.Tests = append(res.Tests, TestResult{Ord: t.Ord, Verdict: "TLE", Skipped: true,
					Message: "Not run: the total time limit was already used up."})
				holds = append(holds, false)
				continue
			}
		}
		tr, err := j.runTest(jb, t, testLimit, true)
		if err != nil {
			tr = testRun{TestResult: TestResult{Ord: t.Ord, Verdict: "JE", Message: err.Error()}}
		}
		// Near-limit TLEs get one rerun, and the faster run counts (PLAN.md section 4.1).
		if !total && tr.Verdict == "TLE" && tr.nearLimit {
			again, err := j.runTest(jb, t, testLimit, true)
			if err == nil {
				if again.TimeMs < tr.TimeMs {
					again.SlowerTimeMs = tr.TimeMs
					tr = again
				} else {
					tr.SlowerTimeMs = again.TimeMs
				}
			}
		}
		usedMs += tr.TimeMs
		holds = append(holds, tr.forceHold)
		res.Tests = append(res.Tests, tr.TestResult)
		report(ProgressEvent{Event: "test", Ord: t.Ord, Verdict: tr.Verdict, WallMs: tr.WallMs})
		if tr.TimeMs > res.TimeMs {
			res.TimeMs = tr.TimeMs
		}
		if tr.MemoryKb > res.MemoryKb {
			res.MemoryKb = tr.MemoryKb
		}
	}
	res.Verdict = Overall(res.Tests)
	// Rule 4 only holds the submission when that test decides the verdict.
	for i, t := range res.Tests {
		if t.Verdict != "AC" {
			res.ForceHold = holds[i]
			break
		}
	}
	for _, t := range res.Tests {
		if t.Verdict == "JE" {
			res.JudgeMessage = fmt.Sprintf("Test %d: %s", t.Ord, t.Message)
			break
		}
	}
	return res
}

type testRun struct {
	TestResult
	nearLimit bool
	forceHold bool
}

func expand(argv []string, baseMemoryMb int) []string {
	out := make([]string, len(argv))
	for i, a := range argv {
		out[i] = strings.ReplaceAll(a, "{memory_mb}", strconv.Itoa(baseMemoryMb))
	}
	return out
}

// job is what running a test needs, shared by judging and unrecorded runs.
type job struct {
	sub        Program
	limits     Limits
	comparison Comparison
	// The compiled submission, copied into a fresh box for every test.
	snapshot   string
	keepOutput int
	checker    *Program
	interactor *Program
	// Compiled helpers, set by prepareHelpers.
	checkerDir    string
	interactorDir string
}

// prepareHelpers compiles the job's checker and interactor, or finds them already compiled.
func (j *Judge) prepareHelpers(jb *job) error {
	var err error
	if jb.interactor != nil {
		if jb.interactorDir, err = j.prepareProgram(*jb.interactor, "interactor"); err != nil {
			return err
		}
	} else if jb.checker != nil {
		if jb.checkerDir, err = j.prepareProgram(*jb.checker, "checker"); err != nil {
			return err
		}
	}
	return nil
}

// runTest runs one test. With keepAll false, output and stderr come back only for failing
// tests. An empty AnswerHash skips checking, so a clean run has an empty verdict.
func (j *Judge) runTest(jb job, t TestRef, limitMs int, failingOnly bool) (testRun, error) {
	if jb.interactorDir != "" {
		return j.runInteractive(jb, t, limitMs, failingOnly)
	}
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
	outputKb := jb.limits.OutputKb
	m, err := j.SB.Run(RunSpec{
		Box:       submissionBox,
		Argv:      expand(sub.RunCmd, jb.limits.BaseMemoryMb),
		Stdin:     j.Files.InBox(t.InputHash),
		Stdout:    "out.txt",
		Stderr:    "err.txt",
		TimeMs:    limitMs,
		ExtraMs:   extraTime(limitMs),
		WallMs:    wallTime(limitMs),
		MemoryKb:  jb.limits.MemoryMb * 1024,
		FsizeKb:   outputKb,
		Processes: sub.MaxProcesses,
	})
	if err != nil {
		return testRun{}, err
	}
	outPath := filepath.Join(dir, "out.txt")
	outSize := fileSize(outPath)
	stderr := readHead(filepath.Join(dir, "err.txt"), stderrFailing)

	r := testRun{TestResult: TestResult{
		Ord: t.Ord, TimeMs: m.TimeMs, WallMs: m.WallMs, MemoryKb: m.MemoryKb,
		ExitCode: m.ExitCode, Signal: m.Signal, OutputBytes: outSize,
	}}
	verdict, msg := ClassifyRun(m, limitMs, outputKb, outSize, stderr)
	if verdict == "TLE" {
		r.nearLimit = NearLimit(m, limitMs)
	}
	if verdict == "" && t.AnswerHash != "" {
		if jb.checkerDir != "" {
			verdict, msg, err = j.runChecker(*jb.checker, jb.checkerDir, t, outPath)
			if err != nil {
				verdict, msg = "JE", err.Error()
			}
		} else {
			want, err := os.ReadFile(j.Files.Path(t.AnswerHash))
			if err != nil {
				return testRun{}, err
			}
			got, err := os.ReadFile(outPath)
			if err != nil && !os.IsNotExist(err) {
				return testRun{}, err
			}
			c := Compare(want, got, jb.comparison)
			verdict, msg, r.forceHold = c.Verdict, c.Message, c.ForceHold
		}
	}
	r.Verdict, r.Message = verdict, msg
	if verdict == "AC" && failingOnly {
		r.Stderr = string(cut(stderr, stderrPassing))
	} else {
		r.Stderr = string(stderr)
		r.Output = string(readHead(outPath, jb.keepOutput))
		r.OutputTruncated = outSize > int64(jb.keepOutput)
	}
	return r, nil
}

// extraTime is how far past the CPU limit isolate lets a program run before killing it, so
// near-limit runs can be measured and rerun.
func extraTime(limitMs int) int {
	if extra := limitMs / 4; extra > 200 {
		return extra
	}
	return 200
}

// wallTime is the wall-clock backstop, 2.5 times the CPU limit (PLAN.md section 4.1).
func wallTime(limitMs int) int { return limitMs*5/2 + 500 }

// compile puts a program's files in a fresh box, compiles it if its language needs that, and
// copies the result to dest.
func (j *Judge) compile(p Program, baseMemoryMb, box int, dest string) (CompileResult, error) {
	dir, err := j.SB.Init(box)
	if err != nil {
		return CompileResult{}, err
	}
	defer j.SB.Cleanup(box)
	uid, gid := j.SB.Owner(box)
	if p.Source != "" || p.SourceHash == "" {
		if err := writeOwned(filepath.Join(dir, p.SourceName), []byte(p.Source), uid, gid); err != nil {
			return CompileResult{}, err
		}
	} else if err := copyOwned(j.Files.Path(p.SourceHash), filepath.Join(dir, p.SourceName), uid, gid); err != nil {
		return CompileResult{}, err
	}
	for _, f := range p.ExtraFiles {
		if err := copyOwned(j.Files.Path(f.Hash), filepath.Join(dir, filepath.Base(f.Name)), uid, gid); err != nil {
			return CompileResult{}, err
		}
	}

	res := CompileResult{OK: true}
	if len(p.CompileCmd) > 0 {
		m, err := j.SB.Run(RunSpec{
			Box:            box,
			Argv:           expand(p.CompileCmd, baseMemoryMb),
			Stdout:         "compile.txt",
			StderrToStdout: true,
			TimeMs:         compileTimeMs,
			ExtraMs:        1000,
			WallMs:         compileWallMs,
			MemoryKb:       compileMemoryMb * 1024,
			FsizeKb:        compileFsizeKb,
			Processes:      compileProcs,
		})
		if err != nil {
			return CompileResult{}, err
		}
		logPath := filepath.Join(dir, "compile.txt")
		out := string(readHead(logPath, compileOutput))
		os.Remove(logPath)
		res.TimeMs = m.TimeMs
		switch {
		case m.Status == "XX":
			return CompileResult{}, fmt.Errorf("the sandbox failed while compiling: %s", m.Message)
		case m.OOM:
			res.OK = false
			out += "\nThe compiler ran out of memory."
		case m.Status == "TO":
			res.OK = false
			out += fmt.Sprintf("\nCompiling took longer than %d seconds.", compileTimeMs/1000)
		case m.Status != "" || m.ExitCode != 0:
			res.OK = false
		}
		res.Output = strings.TrimSpace(out)
	}
	if res.OK {
		os.RemoveAll(dest)
		if err := copyDir(dir, dest, -1, -1); err != nil {
			return CompileResult{}, err
		}
	}
	return res, nil
}

// prepareProgram compiles a checker, interactor or test box program once and keeps it, keyed by
// its source and commands. What names the program in errors.
func (j *Judge) prepareProgram(p Program, what string) (string, error) {
	h := sha256.New()
	fmt.Fprintf(h, "%s\x00%s\x00%s\x00%s", p.SourceHash, p.SourceName, strings.Join(p.CompileCmd, "\x01"), strings.Join(p.RunCmd, "\x01"))
	for _, f := range p.ExtraFiles {
		fmt.Fprintf(h, "\x00%s=%s", f.Name, f.Hash)
	}
	dest := filepath.Join(j.ProgramsDir, hex.EncodeToString(h.Sum(nil)))
	if _, err := os.Stat(filepath.Join(dest, ".ok")); err == nil {
		return dest, nil
	}
	res, err := j.compile(p, checkerMemoryMb, helperBox, dest)
	if err != nil {
		return "", err
	}
	if !res.OK {
		return "", fmt.Errorf("the %s didn't compile: %s", what, res.Output)
	}
	if err := os.WriteFile(filepath.Join(dest, ".ok"), nil, 0o644); err != nil {
		return "", err
	}
	return dest, nil
}

// runChecker runs a Kattis output validator: `checker input answer feedback_dir < team_output`.
// Exit code 42 accepts and 43 rejects. Anything else is our problem, not the team's.
func (j *Judge) runChecker(p Program, programDir string, t TestRef, outputPath string) (string, string, error) {
	dir, feedback, err := j.helperBox(programDir)
	if err != nil {
		return "", "", err
	}
	defer j.SB.Cleanup(helperBox)
	uid, gid := j.SB.Owner(helperBox)
	if _, err := os.Stat(outputPath); os.IsNotExist(err) {
		if err := writeOwned(filepath.Join(dir, "team_output"), nil, uid, gid); err != nil {
			return "", "", err
		}
	} else if err := copyOwned(outputPath, filepath.Join(dir, "team_output"), uid, gid); err != nil {
		return "", "", err
	}
	argv := append(expand(p.RunCmd, checkerMemoryMb), j.Files.InBox(t.InputHash), j.Files.InBox(t.AnswerHash), "feedback/")
	m, err := j.SB.Run(RunSpec{
		Box:            helperBox,
		Argv:           argv,
		Stdin:          "team_output",
		Stdout:         "checker.txt",
		StderrToStdout: true,
		TimeMs:         checkerTimeMs,
		ExtraMs:        1000,
		WallMs:         checkerTimeMs * 2,
		MemoryKb:       checkerMemoryMb * 1024,
		FsizeKb:        64 * 1024,
		Processes:      p.MaxProcesses,
	})
	if err != nil {
		return "", "", err
	}
	msg := strings.TrimSpace(string(readHead(filepath.Join(feedback, "judgemessage.txt"), 2048)))
	switch {
	case m.Status == "" || m.Status == "RE":
		switch m.ExitCode {
		case 42:
			return "AC", msg, nil
		case 43:
			return "WA", msg, nil
		}
	}
	out := strings.TrimSpace(string(readHead(filepath.Join(dir, "checker.txt"), 2048)))
	return "JE", fmt.Sprintf("The checker failed (status %q, exit code %d): %s %s", m.Status, m.ExitCode, msg, out), nil
}

func fileSize(path string) int64 {
	info, err := os.Stat(path)
	if err != nil {
		return 0
	}
	return info.Size()
}

func readHead(path string, n int) []byte {
	f, err := os.Open(path)
	if err != nil {
		return nil
	}
	defer f.Close()
	buf := make([]byte, n)
	k, _ := io.ReadFull(f, buf)
	return buf[:k]
}

func cut(b []byte, n int) []byte {
	if len(b) > n {
		return b[:n]
	}
	return b
}

func writeOwned(path string, data []byte, uid, gid int) error {
	if err := os.WriteFile(path, data, 0o644); err != nil {
		return err
	}
	return chown(path, uid, gid)
}

func copyOwned(src, dst string, uid, gid int) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.OpenFile(dst, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o644)
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, in); err != nil {
		out.Close()
		return err
	}
	if err := out.Close(); err != nil {
		return err
	}
	return chown(dst, uid, gid)
}

func chown(path string, uid, gid int) error {
	if uid < 0 {
		return nil
	}
	return os.Lchown(path, uid, gid)
}

// copyDir copies a directory tree, keeping file modes. A uid of -1 keeps the agent as owner.
func copyDir(src, dst string, uid, gid int) error {
	return filepath.Walk(src, func(path string, info os.FileInfo, err error) error {
		if err != nil {
			return err
		}
		rel, _ := filepath.Rel(src, path)
		target := filepath.Join(dst, rel)
		switch {
		case info.IsDir():
			if rel != "." {
				if err := os.MkdirAll(target, info.Mode().Perm()|0o700); err != nil {
					return err
				}
			} else if err := os.MkdirAll(target, 0o755); err != nil {
				return err
			}
			if rel == "." {
				return nil
			}
			return chown(target, uid, gid)
		case info.Mode()&os.ModeSymlink != 0:
			link, err := os.Readlink(path)
			if err != nil {
				return err
			}
			if err := os.Symlink(link, target); err != nil {
				return err
			}
			return chown(target, uid, gid)
		case info.Mode().IsRegular():
			if err := copyOwned(path, target, uid, gid); err != nil {
				return err
			}
			return os.Chmod(target, info.Mode().Perm()|0o644)
		}
		return nil
	})
}
