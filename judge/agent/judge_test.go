package main

import (
	"crypto/sha256"
	"encoding/hex"
	"io"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"testing"
	"time"
)

// fakeSandbox stands in for isolate. Each box is a temp dir, and runs follow a script.
type fakeSandbox struct {
	t    *testing.T
	root string
	dirs map[int]string
	// run decides what a run does. It may write files in the box.
	run func(spec RunSpec, dir string) Meta
	// start plays an interactive program, reading and writing its pipes like a process would.
	start func(spec RunSpec, dir string, stdin io.Reader, stdout io.Writer) Meta
	mu    sync.Mutex
	calls []RunSpec
}

type fakeProc struct{ done chan Meta }

func (p *fakeProc) Wait() (Meta, error) { return <-p.done, nil }

// Start keeps its own copies of the pipe ends, like a real process, since the caller closes its
// copies straight after.
func (s *fakeSandbox) Start(spec RunSpec, stdin, stdout *os.File) (Proc, error) {
	s.mu.Lock()
	s.calls = append(s.calls, spec)
	dir := s.dirs[spec.Box]
	s.mu.Unlock()
	in, err := dup(stdin)
	if err != nil {
		return nil, err
	}
	out, err := dup(stdout)
	if err != nil {
		return nil, err
	}
	p := &fakeProc{done: make(chan Meta, 1)}
	go func() {
		m := s.start(spec, dir, in, out)
		in.Close()
		out.Close()
		p.done <- m
	}()
	return p, nil
}

func dup(f *os.File) (*os.File, error) {
	fd, err := syscall.Dup(int(f.Fd()))
	if err != nil {
		return nil, err
	}
	return os.NewFile(uintptr(fd), f.Name()), nil
}

func (s *fakeSandbox) Init(box int) (string, error) {
	s.Cleanup(box)
	dir, err := os.MkdirTemp(s.root, "box")
	if err != nil {
		return "", err
	}
	s.dirs[box] = dir
	return dir, nil
}

func (s *fakeSandbox) Cleanup(box int) {
	if d, ok := s.dirs[box]; ok {
		os.RemoveAll(d)
		delete(s.dirs, box)
	}
}

func (s *fakeSandbox) Owner(int) (int, int) { return -1, -1 }

func (s *fakeSandbox) Run(spec RunSpec) (Meta, error) {
	s.mu.Lock()
	s.calls = append(s.calls, spec)
	s.mu.Unlock()
	return s.run(spec, s.dirs[spec.Box]), nil
}

type fixture struct {
	j     *Judge
	sb    *fakeSandbox
	files *Files
}

func newFixture(t *testing.T) *fixture {
	root := t.TempDir()
	files, err := NewFiles(filepath.Join(root, "cache"), 1<<30)
	if err != nil {
		t.Fatal(err)
	}
	sb := &fakeSandbox{t: t, root: root, dirs: map[int]string{}}
	work := filepath.Join(root, "work")
	progs := filepath.Join(root, "programs")
	os.MkdirAll(work, 0o755)
	os.MkdirAll(progs, 0o755)
	return &fixture{j: &Judge{SB: sb, Files: files, WorkDir: work, ProgramsDir: progs}, sb: sb, files: files}
}

func (f *fixture) put(t *testing.T, content string) string {
	sum := sha256.Sum256([]byte(content))
	h := hex.EncodeToString(sum[:])
	if err := f.files.Put(h, strings.NewReader(content)); err != nil {
		t.Fatal(err)
	}
	return h
}

// tests stores inputs "in<n>" with answers and returns refs.
func (f *fixture) tests(t *testing.T, answers ...string) []TestRef {
	var out []TestRef
	for i, a := range answers {
		out = append(out, TestRef{Ord: i + 1, InputHash: f.put(t, "in"+string(rune('1'+i))), AnswerHash: f.put(t, a)})
	}
	return out
}

func request(tests []TestRef) JudgeRequest {
	return JudgeRequest{
		Submission:      Program{SourceName: "main.c", Source: "int main(){}", CompileCmd: []string{"gcc", "main.c"}, RunCmd: []string{"./main"}, MaxProcesses: 1},
		Limits:          Limits{TimeMs: 1000, TimeMode: "per_test", MemoryMb: 256, BaseMemoryMb: 256, OutputKb: 1024},
		Comparison:      Comparison{LenientWhitespace: true},
		Tests:           tests,
		Kind:            "standard",
		KeepOutputBytes: 1000,
	}
}

func isCompile(spec RunSpec) bool { return spec.Stdout == "compile.txt" }

// testIndex reads which test a run is for from its stdin path, "/data/<hash>".
func (f *fixture) inputOf(t *testing.T, spec RunSpec) string {
	b, err := os.ReadFile(f.files.Path(strings.TrimPrefix(spec.Stdin, DataMount+"/")))
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func write(dir, name, content string) {
	os.WriteFile(filepath.Join(dir, name), []byte(content), 0o644)
}

func TestCompileError(t *testing.T) {
	f := newFixture(t)
	f.sb.run = func(spec RunSpec, dir string) Meta {
		write(dir, "compile.txt", "main.c:1: error: expected ';'")
		return Meta{Status: "RE", ExitCode: 1}
	}
	res := f.j.Run(request(f.tests(t, "1\n")))
	if res.Verdict != "CE" || res.Compile.OK || !strings.Contains(res.Compile.Output, "expected ';'") {
		t.Fatalf("got %+v", res)
	}
	if len(res.Tests) != 0 {
		t.Fatal("no tests run after a compile error")
	}
}

func TestEveryTestRunsAndFirstFailureDecides(t *testing.T) {
	f := newFixture(t)
	f.sb.run = func(spec RunSpec, dir string) Meta {
		if isCompile(spec) {
			write(dir, "main", "binary")
			return Meta{}
		}
		if _, err := os.Stat(filepath.Join(dir, "main")); err != nil {
			t.Fatal("compiled program missing from the test box")
		}
		switch f.inputOf(t, spec) {
		case "in1":
			write(dir, "out.txt", "1\n")
			return Meta{TimeMs: 100}
		case "in2":
			write(dir, "out.txt", "wrong\n")
			return Meta{TimeMs: 200}
		case "in3":
			return Meta{TimeMs: 1300, Status: "TO", Killed: true}
		default:
			write(dir, "out.txt", "4\n")
			return Meta{TimeMs: 50, MemoryKb: 9000}
		}
	}
	res := f.j.Run(request(f.tests(t, "1\n", "2\n", "3\n", "4\n")))
	if res.Verdict != "WA" {
		t.Fatalf("verdict %s", res.Verdict)
	}
	got := []string{}
	for _, r := range res.Tests {
		got = append(got, r.Verdict)
	}
	if strings.Join(got, ",") != "AC,WA,TLE,AC" {
		t.Fatalf("tests %v", got)
	}
	if res.TimeMs != 1300 || res.MemoryKb != 9000 {
		t.Fatalf("max time %d, memory %d", res.TimeMs, res.MemoryKb)
	}
	if res.Tests[1].Output != "wrong\n" || res.Tests[0].Output != "" {
		t.Fatal("output kept only for failing tests")
	}
}

func TestProgressReportsEachTest(t *testing.T) {
	f := newFixture(t)
	f.sb.run = func(spec RunSpec, dir string) Meta {
		if isCompile(spec) {
			return Meta{}
		}
		if f.inputOf(t, spec) == "in2" {
			write(dir, "out.txt", "wrong\n")
		} else {
			write(dir, "out.txt", "1\n")
		}
		return Meta{TimeMs: 10, WallMs: 30}
	}
	var events []string
	res := f.j.RunWithProgress(request(f.tests(t, "1\n", "2\n")), func(e ProgressEvent) {
		events = append(events, e.Event+":"+e.Verdict)
	})
	if res.Verdict != "WA" {
		t.Fatalf("verdict %s", res.Verdict)
	}
	if got := strings.Join(events, ","); got != "compiled:,test:AC,test:WA" {
		t.Fatalf("events %s", got)
	}
}

func TestNearLimitRerunCountsFasterRun(t *testing.T) {
	f := newFixture(t)
	runs := 0
	f.sb.run = func(spec RunSpec, dir string) Meta {
		if isCompile(spec) {
			return Meta{}
		}
		runs++
		write(dir, "out.txt", "1\n")
		if runs == 1 {
			return Meta{TimeMs: 1060, Status: "TO"}
		}
		return Meta{TimeMs: 970}
	}
	res := f.j.Run(request(f.tests(t, "1\n")))
	if res.Verdict != "AC" || runs != 2 {
		t.Fatalf("verdict %s after %d runs", res.Verdict, runs)
	}
	if res.Tests[0].TimeMs != 970 || res.Tests[0].SlowerTimeMs != 1060 {
		t.Fatalf("%+v", res.Tests[0])
	}
}

func TestNearLimitRerunStillSlow(t *testing.T) {
	f := newFixture(t)
	runs := 0
	f.sb.run = func(spec RunSpec, dir string) Meta {
		if isCompile(spec) {
			return Meta{}
		}
		runs++
		return Meta{TimeMs: 1040 + runs*10, Status: "TO"}
	}
	res := f.j.Run(request(f.tests(t, "1\n")))
	if res.Verdict != "TLE" || runs != 2 || res.Tests[0].TimeMs != 1050 || res.Tests[0].SlowerTimeMs != 1060 {
		t.Fatalf("%+v after %d runs", res.Tests[0], runs)
	}
}

func TestFarOverLimitIsNotRerun(t *testing.T) {
	f := newFixture(t)
	runs := 0
	f.sb.run = func(spec RunSpec, dir string) Meta {
		if isCompile(spec) {
			return Meta{}
		}
		runs++
		return Meta{TimeMs: 1250, Status: "TO", Killed: true}
	}
	res := f.j.Run(request(f.tests(t, "1\n")))
	if res.Verdict != "TLE" || runs != 1 {
		t.Fatalf("verdict %s after %d runs", res.Verdict, runs)
	}
}

func TestTotalTimeMode(t *testing.T) {
	f := newFixture(t)
	var limits []int
	f.sb.run = func(spec RunSpec, dir string) Meta {
		if isCompile(spec) {
			return Meta{}
		}
		limits = append(limits, spec.TimeMs)
		write(dir, "out.txt", "1\n")
		if spec.TimeMs < 400 {
			return Meta{TimeMs: spec.TimeMs + 100, Status: "TO", Killed: true}
		}
		return Meta{TimeMs: 400}
	}
	req := request(f.tests(t, "1\n", "1\n", "1\n", "1\n"))
	req.Limits.TimeMode = "total"
	res := f.j.Run(req)
	got := []string{}
	for _, r := range res.Tests {
		got = append(got, r.Verdict)
	}
	if strings.Join(got, ",") != "AC,AC,TLE,TLE" || !res.Tests[3].Skipped {
		t.Fatalf("tests %v, %+v", got, res.Tests)
	}
	if len(limits) != 3 || limits[0] != 1000 || limits[1] != 600 || limits[2] != 200 {
		t.Fatalf("limits %v", limits)
	}
}

func TestTotalJudgingTimeCap(t *testing.T) {
	f := newFixture(t)
	clock := time.Unix(0, 0)
	f.j.Now = func() time.Time { return clock }
	f.sb.run = func(spec RunSpec, dir string) Meta {
		if isCompile(spec) {
			return Meta{}
		}
		// Each test takes 20 seconds of wall time, so the cap (3 * 2 * 1s + 5s, at least 15s) runs out.
		clock = clock.Add(20 * time.Second)
		write(dir, "out.txt", "1\n")
		return Meta{TimeMs: 100}
	}
	res := f.j.Run(request(f.tests(t, "1\n", "1\n")))
	if res.Tests[0].Verdict != "AC" || res.Tests[1].Verdict != "TLE" || !res.Tests[1].Skipped {
		t.Fatalf("%+v", res.Tests)
	}
}

func TestMissingFiles(t *testing.T) {
	f := newFixture(t)
	f.sb.run = func(RunSpec, string) Meta { t.Fatal("nothing should run"); return Meta{} }
	req := request([]TestRef{{Ord: 1, InputHash: strings.Repeat("a", 64), AnswerHash: strings.Repeat("b", 64)}})
	res := f.j.Run(req)
	if len(res.Missing) != 2 {
		t.Fatalf("missing %v", res.Missing)
	}
}

func TestChecker(t *testing.T) {
	f := newFixture(t)
	checkerHash := f.put(t, "checker source")
	helper := f.put(t, "helper header")
	checkerCompiles := 0
	f.sb.run = func(spec RunSpec, dir string) Meta {
		if spec.Box == helperBox && isCompile(spec) {
			checkerCompiles++
			if _, err := os.Stat(filepath.Join(dir, "testlib.h")); err != nil {
				t.Fatal("extra file missing next to the checker")
			}
			write(dir, "checker", "bin")
			return Meta{}
		}
		if isCompile(spec) {
			return Meta{}
		}
		if spec.Box == helperBox {
			out, _ := os.ReadFile(filepath.Join(dir, "team_output"))
			if spec.Argv[len(spec.Argv)-1] != "feedback/" || spec.Stdin != "team_output" {
				t.Fatalf("checker argv %v", spec.Argv)
			}
			if string(out) == "good\n" {
				return Meta{Status: "RE", ExitCode: 42}
			}
			write(dir, "feedback/judgemessage.txt", "too short")
			return Meta{Status: "RE", ExitCode: 43}
		}
		if f.inputOf(t, spec) == "in1" {
			write(dir, "out.txt", "good\n")
		} else {
			write(dir, "out.txt", "bad\n")
		}
		return Meta{TimeMs: 10}
	}
	req := request(f.tests(t, "x\n", "x\n"))
	req.Checker = &Program{SourceName: "checker.cpp", SourceHash: checkerHash, ExtraFiles: []ExtraFile{{Name: "testlib.h", Hash: helper}}, CompileCmd: []string{"g++", "checker.cpp"}, RunCmd: []string{"./checker"}, MaxProcesses: 1}
	res := f.j.Run(req)
	if res.Verdict != "WA" || res.Tests[0].Verdict != "AC" || res.Tests[1].Message != "too short" {
		t.Fatalf("%+v", res)
	}
	f.j.Run(req)
	if checkerCompiles != 1 {
		t.Fatalf("checker compiled %d times, want once", checkerCompiles)
	}
}

func TestCheckerCrashIsJudgingError(t *testing.T) {
	f := newFixture(t)
	checkerHash := f.put(t, "checker source")
	f.sb.run = func(spec RunSpec, dir string) Meta {
		if isCompile(spec) {
			return Meta{}
		}
		if spec.Box == helperBox {
			return Meta{Status: "SG", Signal: 11}
		}
		write(dir, "out.txt", "1\n")
		return Meta{}
	}
	req := request(f.tests(t, "1\n"))
	req.Checker = &Program{SourceName: "c.py", SourceHash: checkerHash, RunCmd: []string{"python3", "c.py"}}
	res := f.j.Run(req)
	if res.Verdict != "JE" || res.JudgeMessage == "" {
		t.Fatalf("%+v", res)
	}
}

func TestForceHoldOnlyWhenItDecides(t *testing.T) {
	f := newFixture(t)
	outputs := map[string]string{"in1": "Enter n: 1\n", "in2": "2\n"}
	f.sb.run = func(spec RunSpec, dir string) Meta {
		if isCompile(spec) {
			return Meta{}
		}
		write(dir, "out.txt", outputs[f.inputOf(t, spec)])
		return Meta{}
	}
	res := f.j.Run(request(f.tests(t, "1\n", "2\n")))
	if res.Verdict != "PE" || !res.ForceHold {
		t.Fatalf("%+v", res)
	}
	outputs = map[string]string{"in1": "0\n", "in2": "Enter n: 2\n"}
	res = f.j.Run(request(f.tests(t, "1\n", "2\n")))
	if res.Verdict != "WA" || res.ForceHold {
		t.Fatalf("a WA on an earlier test decides, so no hold: %+v", res)
	}
}

func TestMemoryPlaceholder(t *testing.T) {
	f := newFixture(t)
	var argv []string
	f.sb.run = func(spec RunSpec, dir string) Meta {
		if !isCompile(spec) {
			argv = spec.Argv
			write(dir, "out.txt", "1\n")
		}
		return Meta{}
	}
	req := request(f.tests(t, "1\n"))
	req.Submission.RunCmd = []string{"java", "-Xmx{memory_mb}m", "Main"}
	req.Limits.MemoryMb = 512
	f.j.Run(req)
	if strings.Join(argv, " ") != "java -Xmx256m Main" {
		t.Fatalf("argv %v", argv)
	}
}

func TestUnsupportedKind(t *testing.T) {
	f := newFixture(t)
	req := request(nil)
	req.Kind = "quantum"
	if res := f.j.Run(req); res.Verdict != "JE" {
		t.Fatalf("%+v", res)
	}
	req.Kind = "interactive"
	if res := f.j.Run(req); res.Verdict != "JE" || !strings.Contains(res.JudgeMessage, "no interactor") {
		t.Fatalf("interactive with no interactor: %+v", res)
	}
}
