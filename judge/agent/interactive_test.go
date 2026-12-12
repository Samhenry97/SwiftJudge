package main

import (
	"bufio"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// interactiveRequest has an interactor that sends "ping", expects "pong" back, then accepts.
func (f *fixture) interactiveRequest(t *testing.T, tests int) JudgeRequest {
	answers := make([]string, tests)
	for i := range answers {
		answers[i] = "pong"
	}
	req := request(f.tests(t, answers...))
	req.Kind = "interactive"
	req.Interactor = &Program{SourceName: "interactor.py", SourceHash: f.put(t, "interactor source"), RunCmd: []string{"python3", "interactor.py"}, MaxProcesses: 1}
	return req
}

// pingPong plays the interactor: send ping, read a line, accept it if it's pong.
func pingPong(spec RunSpec, dir string, stdin io.Reader, stdout io.Writer) Meta {
	fmt.Fprintln(stdout, "ping")
	line, err := bufio.NewReader(stdin).ReadString('\n')
	if err != nil && line == "" {
		os.WriteFile(filepath.Join(dir, "feedback", "judgemessage.txt"), []byte("no reply"), 0o644)
		return Meta{Status: "RE", ExitCode: 43}
	}
	if strings.TrimSpace(line) == "pong" {
		return Meta{Status: "RE", ExitCode: 42}
	}
	os.WriteFile(filepath.Join(dir, "feedback", "judgemessage.txt"), []byte("said "+strings.TrimSpace(line)), 0o644)
	return Meta{Status: "RE", ExitCode: 43}
}

func TestInteractiveAccepted(t *testing.T) {
	f := newFixture(t)
	f.sb.run = func(spec RunSpec, dir string) Meta { return Meta{} }
	f.sb.start = func(spec RunSpec, dir string, stdin io.Reader, stdout io.Writer) Meta {
		if spec.Box == helperBox {
			if spec.Argv[len(spec.Argv)-1] != "feedback/" || len(spec.Argv) != 5 {
				t.Errorf("interactor argv %v", spec.Argv)
			}
			return pingPong(spec, dir, stdin, stdout)
		}
		line, _ := bufio.NewReader(stdin).ReadString('\n')
		if line == "ping\n" {
			fmt.Fprintln(stdout, "pong")
		}
		return Meta{TimeMs: 30}
	}
	res := f.j.Run(f.interactiveRequest(t, 2))
	if res.Verdict != "AC" || len(res.Tests) != 2 || res.Tests[1].Verdict != "AC" {
		t.Fatalf("%+v", res)
	}
	if res.Tests[0].Transcript != nil {
		t.Fatal("transcripts are kept only for failing tests")
	}
}

func TestInteractiveWrongAnswerWithTranscript(t *testing.T) {
	f := newFixture(t)
	f.sb.run = func(spec RunSpec, dir string) Meta { return Meta{} }
	f.sb.start = func(spec RunSpec, dir string, stdin io.Reader, stdout io.Writer) Meta {
		if spec.Box == helperBox {
			return pingPong(spec, dir, stdin, stdout)
		}
		r := bufio.NewReader(stdin)
		r.ReadString('\n')
		fmt.Fprintln(stdout, "pang")
		// Keep reading after the interactor gives up: the closed pipe ends it.
		if _, err := r.ReadString('\n'); err == io.EOF {
			return Meta{Status: "RE", ExitCode: 1, TimeMs: 10}
		}
		return Meta{}
	}
	res := f.j.Run(f.interactiveRequest(t, 1))
	tr := res.Tests[0]
	if res.Verdict != "WA" || tr.Message != "said pang" {
		t.Fatalf("%+v", res)
	}
	if len(tr.Transcript) != 2 || tr.Transcript[0] != (Chunk{"i", "ping\n"}) || tr.Transcript[1] != (Chunk{"s", "pang\n"}) {
		t.Fatalf("transcript %+v", tr.Transcript)
	}
}

func TestInteractiveIdleLimit(t *testing.T) {
	f := newFixture(t)
	f.sb.run = func(spec RunSpec, dir string) Meta { return Meta{} }
	f.sb.start = func(spec RunSpec, dir string, stdin io.Reader, stdout io.Writer) Meta {
		if spec.Box == helperBox {
			// Waits for a first message that never comes.
			io.ReadAll(stdin)
			return Meta{Status: "RE", ExitCode: 43}
		}
		// Waits too: it "wrote" its answer into a buffer it never flushed.
		io.ReadAll(stdin)
		return Meta{TimeMs: 5, WallMs: 2100}
	}
	req := f.interactiveRequest(t, 1)
	req.Limits.TimeMs = 500
	res := f.j.Run(req)
	if res.Verdict != "TLE" || !strings.Contains(res.Tests[0].Message, "Did you flush") {
		t.Fatalf("%+v", res)
	}
}

func TestInteractiveSubmissionCrashFirst(t *testing.T) {
	f := newFixture(t)
	f.sb.run = func(spec RunSpec, dir string) Meta { return Meta{} }
	f.sb.start = func(spec RunSpec, dir string, stdin io.Reader, stdout io.Writer) Meta {
		if spec.Box == helperBox {
			return pingPong(spec, dir, stdin, stdout)
		}
		return Meta{Status: "SG", Signal: 11}
	}
	res := f.j.Run(f.interactiveRequest(t, 1))
	if res.Verdict != "RE" {
		t.Fatalf("%+v", res)
	}
}

func TestInteractiveOutputLimit(t *testing.T) {
	f := newFixture(t)
	f.sb.run = func(spec RunSpec, dir string) Meta { return Meta{} }
	f.sb.start = func(spec RunSpec, dir string, stdin io.Reader, stdout io.Writer) Meta {
		if spec.Box == helperBox {
			io.Copy(io.Discard, stdin)
			return Meta{Status: "RE", ExitCode: 43}
		}
		chunk := []byte(strings.Repeat("x", 4096))
		for {
			if _, err := stdout.Write(chunk); err != nil {
				return Meta{Status: "SG", Signal: 13}
			}
		}
	}
	req := f.interactiveRequest(t, 1)
	req.Limits.OutputKb = 64
	res := f.j.Run(req)
	if res.Verdict != "OLE" {
		t.Fatalf("%+v", res)
	}
}

// The interactor rejected the answer and quit, then the submission kept writing into the closed
// pipe until it went over the limit. The interactor decided first, so it's a wrong answer.
func TestInteractorRejectsBeforeOutputLimit(t *testing.T) {
	f := newFixture(t)
	f.sb.run = func(spec RunSpec, dir string) Meta { return Meta{} }
	rejected := make(chan struct{})
	f.sb.start = func(spec RunSpec, dir string, stdin io.Reader, stdout io.Writer) Meta {
		if spec.Box == helperBox {
			stdin.Read(make([]byte, 1))
			defer close(rejected)
			return Meta{Status: "RE", ExitCode: 43}
		}
		stdout.Write([]byte("1\n"))
		<-rejected
		time.Sleep(20 * time.Millisecond)
		chunk := []byte(strings.Repeat("x", 4096))
		for {
			if _, err := stdout.Write(chunk); err != nil {
				return Meta{Status: "SG", Signal: 13}
			}
		}
	}
	req := f.interactiveRequest(t, 1)
	req.Limits.OutputKb = 64
	res := f.j.Run(req)
	if res.Verdict != "WA" {
		t.Fatalf("%+v", res)
	}
}

func TestInteractorCrashIsJudgingError(t *testing.T) {
	f := newFixture(t)
	f.sb.run = func(spec RunSpec, dir string) Meta { return Meta{} }
	f.sb.start = func(spec RunSpec, dir string, stdin io.Reader, stdout io.Writer) Meta {
		if spec.Box == helperBox {
			return Meta{Status: "RE", ExitCode: 1}
		}
		io.ReadAll(stdin)
		return Meta{}
	}
	res := f.j.Run(f.interactiveRequest(t, 1))
	if res.Verdict != "JE" || res.JudgeMessage == "" {
		t.Fatalf("%+v", res)
	}
}

func TestRunCustomInput(t *testing.T) {
	f := newFixture(t)
	sample := f.tests(t, "2\n")[0]
	compiles := 0
	f.sb.run = func(spec RunSpec, dir string) Meta {
		if isCompile(spec) {
			compiles++
			return Meta{}
		}
		in := f.inputOf(t, spec)
		write(dir, "out.txt", "got "+in+"\n")
		write(dir, "err.txt", "debug")
		return Meta{TimeMs: 12}
	}
	req := RunRequest{
		Kind:            "standard",
		Submission:      request(nil).Submission,
		Limits:          request(nil).Limits,
		Comparison:      Comparison{LenientWhitespace: true},
		Inputs:          []RunInput{{Input: "hello"}, {InputHash: sample.InputHash, AnswerHash: sample.AnswerHash}},
		KeepOutputBytes: 1000,
	}
	res := f.j.RunOnce(req)
	if res.Error != "" || compiles != 1 || len(res.Results) != 2 {
		t.Fatalf("%+v, %d compiles", res, compiles)
	}
	custom, samp := res.Results[0], res.Results[1]
	if custom.Verdict != "" || custom.Stdout != "got hello\n" || custom.Stderr != "debug" || custom.TimeMs != 12 {
		t.Fatalf("custom %+v", custom)
	}
	if samp.Verdict != "WA" || samp.Stdout != "got in1\n" {
		t.Fatalf("sample %+v", samp)
	}
}

func TestRunTestBoxQuery(t *testing.T) {
	f := newFixture(t)
	progHash := f.put(t, "hidden program")
	compiles := 0
	f.sb.run = func(spec RunSpec, dir string) Meta {
		if isCompile(spec) {
			compiles++
			write(dir, "hidden", "bin")
			return Meta{}
		}
		if _, err := os.Stat(filepath.Join(dir, "hidden")); err != nil {
			t.Fatal("the compiled hidden program should be in the box")
		}
		write(dir, "out.txt", strings.ToUpper(f.inputOf(t, spec)))
		return Meta{TimeMs: 3}
	}
	req := RunRequest{
		Kind:            "testbox",
		Program:         &Program{SourceName: "hidden.c", SourceHash: progHash, CompileCmd: []string{"gcc", "hidden.c"}, RunCmd: []string{"./hidden"}, MaxProcesses: 1},
		Limits:          request(nil).Limits,
		Inputs:          []RunInput{{Input: "abc"}},
		KeepOutputBytes: 1000,
	}
	res := f.j.RunOnce(req)
	if res.Error != "" || res.Results[0].Stdout != "ABC" || res.Results[0].Verdict != "" {
		t.Fatalf("%+v", res)
	}
	f.j.RunOnce(req)
	if compiles != 1 {
		t.Fatalf("the hidden program compiled %d times, want once", compiles)
	}
}

func TestInteractiveSampleRun(t *testing.T) {
	f := newFixture(t)
	f.sb.run = func(spec RunSpec, dir string) Meta { return Meta{} }
	f.sb.start = func(spec RunSpec, dir string, stdin io.Reader, stdout io.Writer) Meta {
		if spec.Box == helperBox {
			return pingPong(spec, dir, stdin, stdout)
		}
		bufio.NewReader(stdin).ReadString('\n')
		fmt.Fprintln(stdout, "pong")
		return Meta{}
	}
	jr := f.interactiveRequest(t, 1)
	req := RunRequest{
		Kind: "interactive", Submission: jr.Submission, Limits: jr.Limits, Interactor: jr.Interactor,
		Inputs:          []RunInput{{InputHash: jr.Tests[0].InputHash, AnswerHash: jr.Tests[0].AnswerHash}, {Input: "custom"}},
		KeepOutputBytes: 1000,
	}
	res := f.j.RunOnce(req)
	if res.Error != "" || res.Results[0].Verdict != "AC" || len(res.Results[0].Transcript) != 2 {
		t.Fatalf("%+v", res)
	}
	if res.Results[1].Verdict != "" || len(res.Results[1].Transcript) != 2 {
		t.Fatalf("custom input on an interactive problem shows the exchange, no verdict: %+v", res.Results[1])
	}
}
