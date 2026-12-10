package main

import (
	"syscall"
	"testing"
)

func TestClassifyRun(t *testing.T) {
	const limit = 1000
	const outKb = 64
	cases := []struct {
		name    string
		m       Meta
		out     int64
		stderr  string
		verdict string
	}{
		{"clean", Meta{TimeMs: 500}, 10, "", ""},
		{"sandbox failure", Meta{Status: "XX", Message: "boom"}, 0, "", "JE"},
		{"cgroup OOM", Meta{OOM: true, Status: "SG", Signal: 9}, 0, "", "MLE"},
		{"OOM beats time", Meta{OOM: true, TimeMs: 5000, Status: "TO"}, 0, "", "MLE"},
		{"over CPU limit", Meta{TimeMs: 1250, Status: "TO", Killed: true}, 0, "", "TLE"},
		{"just over, not killed", Meta{TimeMs: 1050, Status: "TO"}, 0, "", "TLE"},
		{"wall time only", Meta{TimeMs: 10, WallMs: 3000, Status: "TO", Killed: true}, 0, "", "TLE"},
		{"output limit by signal", Meta{Status: "SG", Signal: int(syscall.SIGXFSZ)}, outKb * 1024, "", "OLE"},
		{"output over limit", Meta{}, outKb*1024 + 1, "", "OLE"},
		{"other file too large", Meta{Status: "SG", Signal: int(syscall.SIGXFSZ)}, 10, "", "RE"},
		{"non-zero exit", Meta{Status: "RE", ExitCode: 1}, 0, "", "RE"},
		{"segfault", Meta{Status: "SG", Signal: 11}, 0, "", "RE"},
		{"Java heap", Meta{Status: "RE", ExitCode: 1}, 0, "Exception in thread \"main\" java.lang.OutOfMemoryError: Java heap space", "MLE"},
		{"Python MemoryError", Meta{Status: "RE", ExitCode: 1}, 0, "MemoryError", "MLE"},
		{"bad_alloc", Meta{Status: "SG", Signal: 6}, 0, "terminate called after throwing an instance of 'std::bad_alloc'", "MLE"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			v, _ := ClassifyRun(tc.m, limit, outKb, tc.out, []byte(tc.stderr))
			if v != tc.verdict {
				t.Fatalf("got %q, want %q", v, tc.verdict)
			}
		})
	}
}

func TestNearLimit(t *testing.T) {
	if !NearLimit(Meta{TimeMs: 1080}, 1000) {
		t.Fatal("8% over and not killed is near the limit")
	}
	if !NearLimit(Meta{TimeMs: 1100}, 1000) {
		t.Fatal("exactly 10% over is near the limit")
	}
	if NearLimit(Meta{TimeMs: 1101}, 1000) {
		t.Fatal("over 10% isn't near")
	}
	if NearLimit(Meta{TimeMs: 1050, Killed: true}, 1000) {
		t.Fatal("killed runs aren't near")
	}
	if NearLimit(Meta{TimeMs: 900}, 1000) {
		t.Fatal("under the limit isn't a TLE")
	}
}

func TestOverall(t *testing.T) {
	r := func(vs ...string) []TestResult {
		var out []TestResult
		for i, v := range vs {
			out = append(out, TestResult{Ord: i + 1, Verdict: v})
		}
		return out
	}
	if Overall(r("AC", "AC")) != "AC" {
		t.Fatal("all pass")
	}
	if Overall(r("AC", "TLE", "WA")) != "TLE" {
		t.Fatal("first failing test decides")
	}
	if Overall(r("WA", "JE")) != "WA" {
		t.Fatal("first failing test decides, even before a judging error")
	}
	if Overall(nil) != "AC" {
		t.Fatal("no tests")
	}
}
