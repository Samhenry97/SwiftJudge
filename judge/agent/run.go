package main

// Runs nobody records: sample runs, custom input (PLAN.md section 8) and test box queries
// (section 7.2). They use the same boxes and limits as judging, but there's no near-limit rerun
// and every result comes back with its output.

import (
	"crypto/sha256"
	"encoding/hex"
	"os"
	"path/filepath"
	"strings"
)

// MaxRunInputs caps how many inputs one run request can carry: the samples of one problem.
const MaxRunInputs = 20

func runError(msg string) RunResponse {
	return RunResponse{Error: msg, Results: []RunResult{}}
}

// stash puts inline inputs in the file cache so boxes can read them like test files.
func (j *Judge) stash(inputs []RunInput) ([]TestRef, error) {
	refs := make([]TestRef, len(inputs))
	for i, in := range inputs {
		h := in.InputHash
		if in.Input != "" || h == "" {
			sum := sha256.Sum256([]byte(in.Input))
			h = hex.EncodeToString(sum[:])
			if !j.Files.Has(h) {
				if err := j.Files.Put(h, strings.NewReader(in.Input)); err != nil {
					return nil, err
				}
			}
		}
		refs[i] = TestRef{Ord: i + 1, InputHash: h, AnswerHash: in.AnswerHash}
	}
	return refs, nil
}

func runNeededFiles(req RunRequest) []string {
	var out []string
	for _, in := range req.Inputs {
		if in.Input == "" && in.InputHash != "" {
			out = append(out, in.InputHash)
		}
		if in.AnswerHash != "" {
			out = append(out, in.AnswerHash)
		}
	}
	progs := []*Program{req.Checker, req.Interactor, req.Program}
	if req.Kind != "testbox" {
		progs = append(progs, &req.Submission)
	}
	return append(out, programFiles(progs...)...)
}

// RunOnce compiles once and runs each input in turn.
func (j *Judge) RunOnce(req RunRequest) RunResponse {
	needed := runNeededFiles(req)
	if missing := j.Files.Missing(needed); len(missing) > 0 {
		return RunResponse{Missing: missing, Results: []RunResult{}}
	}
	j.Files.Pin(needed)
	defer j.Files.Pin(nil)
	refs, err := j.stash(req.Inputs)
	if err != nil {
		return runError(err.Error())
	}
	pinned := append([]string{}, needed...)
	for _, r := range refs {
		pinned = append(pinned, r.InputHash)
	}
	j.Files.Pin(pinned)

	jb := job{limits: req.Limits, comparison: req.Comparison, keepOutput: req.KeepOutputBytes}
	res := RunResponse{Results: []RunResult{}}
	switch req.Kind {
	case "testbox":
		if req.Program == nil {
			return runError("The problem has no test box program.")
		}
		// The hidden program is compiled once and kept, like a checker. Its output is the answer,
		// so there's nothing to check it against.
		dir, err := j.prepareProgram(*req.Program, "test box program")
		if err != nil {
			return runError(err.Error())
		}
		jb.sub = *req.Program
		jb.snapshot = dir
		for i := range refs {
			refs[i].AnswerHash = ""
		}
		res.Compile = CompileResult{OK: true}
	case "", "standard", "interactive":
		snapshot := filepath.Join(j.WorkDir, "run")
		defer os.RemoveAll(snapshot)
		compile, err := j.compile(req.Submission, req.Limits.BaseMemoryMb, submissionBox, snapshot)
		if err != nil {
			return runError(err.Error())
		}
		res.Compile = compile
		if !compile.OK {
			return res
		}
		jb.sub = req.Submission
		jb.snapshot = snapshot
		if req.Kind == "interactive" {
			if req.Interactor == nil {
				return runError("The problem is interactive but has no interactor.")
			}
			jb.interactor = req.Interactor
		} else {
			jb.checker = req.Checker
		}
		if err := j.prepareHelpers(&jb); err != nil {
			return runError(err.Error())
		}
	default:
		return runError("This judge can't run " + req.Kind + " problems.")
	}

	for _, t := range refs {
		tr, err := j.runTest(jb, t, req.Limits.TimeMs, false)
		if err != nil {
			tr = testRun{TestResult: TestResult{Verdict: "JE", Message: err.Error()}}
		}
		res.Results = append(res.Results, RunResult{
			Verdict: tr.Verdict, Message: tr.Message,
			TimeMs: tr.TimeMs, WallMs: tr.WallMs, MemoryKb: tr.MemoryKb,
			ExitCode: tr.ExitCode, Signal: tr.Signal,
			Stdout: tr.Output, StdoutBytes: tr.OutputBytes, StdoutTruncated: tr.OutputTruncated,
			Stderr: tr.Stderr, Transcript: tr.Transcript, TranscriptTruncated: tr.TranscriptTruncated,
		})
	}
	return res
}
