package main

// The JSON the JudgeSlot Durable Object sends and gets back. The TypeScript side of this lives in
// src/lib/server/judging/protocol.ts. Keep the two in step.

// Program is something to compile and run: a submission, a checker, an interactor or a test box
// program.
type Program struct {
	// Source files, keyed by file name. The main one is SourceName.
	SourceName string `json:"sourceName"`
	// Inline source, for submissions.
	Source string `json:"source,omitempty"`
	// Cached file hash, for checkers and other problem programs. Used when Source is empty.
	SourceHash string `json:"sourceHash,omitempty"`
	// Helper files placed next to the source before compiling, like testlib.h.
	ExtraFiles []ExtraFile `json:"extraFiles,omitempty"`
	// Null when the language has no compile step.
	CompileCmd []string `json:"compileCmd"`
	RunCmd     []string `json:"runCmd"`
	// pids.max for runs.
	MaxProcesses int `json:"maxProcesses"`
}

type ExtraFile struct {
	Name string `json:"name"`
	Hash string `json:"hash"`
}

type Limits struct {
	// CPU time per test, or for all tests together when TimeMode is "total". Language factor applied.
	TimeMs   int    `json:"timeMs"`
	TimeMode string `json:"timeMode"`
	// cgroup memory. Language factor applied.
	MemoryMb int `json:"memoryMb"`
	// Before the language factor. Replaces {memory_mb} in commands, for Java's -Xmx.
	BaseMemoryMb int `json:"baseMemoryMb"`
	OutputKb     int `json:"outputKb"`
}

type Comparison struct {
	LenientWhitespace bool     `json:"lenientWhitespace"`
	FloatAbs          *float64 `json:"floatAbs"`
	FloatRel          *float64 `json:"floatRel"`
}

type TestRef struct {
	Ord        int    `json:"ord"`
	InputHash  string `json:"inputHash"`
	AnswerHash string `json:"answerHash"`
}

type JudgeRequest struct {
	Submission Program    `json:"submission"`
	Limits     Limits     `json:"limits"`
	Comparison Comparison `json:"comparison"`
	// Kattis output validator. Replaces the built-in comparison.
	Checker *Program  `json:"checker,omitempty"`
	Tests   []TestRef `json:"tests"`
	// How many bytes of output and stderr to send back for failing tests.
	KeepOutputBytes int `json:"keepOutputBytes"`
	// Kind is "standard". Interactive and test box judging arrive in step 7 (PLAN.md section 7).
	Kind string `json:"kind"`
}

type CompileResult struct {
	OK     bool   `json:"ok"`
	Output string `json:"output"`
	TimeMs int    `json:"timeMs"`
}

type TestResult struct {
	Ord      int    `json:"ord"`
	Verdict  string `json:"verdict"`
	TimeMs   int    `json:"timeMs"`
	WallMs   int    `json:"wallMs"`
	MemoryKb int    `json:"memoryKb"`
	ExitCode int    `json:"exitCode"`
	Signal   int    `json:"signal"`
	// Set when a near-limit TLE ran a second time: the slower run's time. The faster run counts.
	SlowerTimeMs int `json:"slowerTimeMs,omitempty"`
	// Set when the test wasn't run, for example once the total time is used up.
	Skipped bool `json:"skipped,omitempty"`
	// From the comparison or the checker, for judges.
	Message string `json:"message,omitempty"`
	// Only for failing tests, cut to KeepOutputBytes.
	Output          string `json:"output,omitempty"`
	OutputBytes     int64  `json:"outputBytes"`
	Stderr          string `json:"stderr,omitempty"`
	OutputTruncated bool   `json:"outputTruncated,omitempty"`
}

type JudgeResponse struct {
	Verdict string        `json:"verdict"`
	Compile CompileResult `json:"compile"`
	Tests   []TestResult  `json:"tests"`
	// The highest time and memory over all tests.
	TimeMs   int `json:"timeMs"`
	MemoryKb int `json:"memoryKb"`
	// True when the verdict needs a judge even if the contest publishes it automatically: a
	// Presentation Error from extra text around the right answer (PLAN.md section 4.4, rule 4).
	ForceHold bool `json:"forceHold"`
	// What went wrong on our side, for a Judging Error.
	JudgeMessage string `json:"judgeMessage,omitempty"`
	// Missing files the agent needs. The caller uploads them and sends the job again.
	Missing []string `json:"missing,omitempty"`
}
