package main

import (
	"bytes"
	"syscall"
)

// Meta is what isolate reports about one run (its --meta file).
type Meta struct {
	// CPU time of the whole cgroup, user plus system.
	TimeMs   int
	WallMs   int
	MemoryKb int
	ExitCode int
	Signal   int
	// RE, SG, TO, XX or empty for a clean exit.
	Status  string
	Killed  bool
	OOM     bool
	Message string
}

// Runtime messages that mean the program ran out of memory, even though the cgroup didn't kill
// it: the JVM's or .NET's heap cap, Python's MemoryError, C++'s bad_alloc.
var outOfMemoryMarkers = [][]byte{
	[]byte("java.lang.OutOfMemoryError"),
	[]byte("System.OutOfMemoryException"),
	[]byte("MemoryError"),
	[]byte("std::bad_alloc"),
	[]byte("failed to allocate memory (NoMemoryError)"),
}

// ClassifyRun turns a finished run into a verdict before its output is compared. An empty verdict
// means the run was clean and its output needs checking. Order matters: a program killed for
// memory often also exits non-zero, and one killed for time may also have hit a signal.
func ClassifyRun(m Meta, timeLimitMs int, outputLimitKb int, stdoutBytes int64, stderr []byte) (verdict, message string) {
	if m.Status == "XX" {
		return "JE", "The sandbox failed: " + m.Message
	}
	if m.OOM {
		return "MLE", ""
	}
	if m.TimeMs > timeLimitMs {
		return "TLE", ""
	}
	if m.Status == "TO" {
		// Under the CPU limit but over the wall limit: sleeping, or waiting for input.
		return "TLE", "Over the wall-time limit while using little CPU. Is it waiting for input?"
	}
	limit := int64(outputLimitKb) * 1024
	if m.Signal == int(syscall.SIGXFSZ) || stdoutBytes > limit {
		if stdoutBytes >= limit {
			return "OLE", ""
		}
		return "RE", "Wrote a file larger than the output limit."
	}
	if m.Status == "RE" || m.Status == "SG" || m.ExitCode != 0 || m.Signal != 0 {
		for _, marker := range outOfMemoryMarkers {
			if bytes.Contains(stderr, marker) {
				return "MLE", ""
			}
		}
		return "RE", m.Message
	}
	return "", ""
}

// NearLimit reports whether a TLE is close enough to the limit to be noise and worth one rerun
// (PLAN.md section 4.1). Runs isolate killed went past the extra time, so they're never close.
func NearLimit(m Meta, timeLimitMs int) bool {
	return !m.Killed && m.TimeMs > timeLimitMs && m.TimeMs*10 <= timeLimitMs*11
}

// Overall is the first failing test in test order, or Accepted (PLAN.md section 4.3).
func Overall(tests []TestResult) string {
	for _, t := range tests {
		if t.Verdict != "AC" {
			return t.Verdict
		}
	}
	return "AC"
}
