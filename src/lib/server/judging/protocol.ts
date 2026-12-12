/**
 * What the JudgeSlot Durable Object sends the judge agent and gets back. The Go side is
 * judge/agent/protocol.go. Keep the two in step.
 */

export type AgentProgram = {
	sourceName: string;
	/** Inline source. The site always sends a hash now, so sources of any size stay out of the JSON. */
	source?: string;
	/** Cached file. The slot uploads it first if the agent lacks it. */
	sourceHash?: string;
	extraFiles?: { name: string; hash: string }[];
	compileCmd: string[] | null;
	runCmd: string[];
	maxProcesses: number;
};

export type JudgeRequest = {
	/** "standard", "interactive" or "testbox". Test box problems judge like standard ones. */
	kind: string;
	submission: AgentProgram;
	limits: {
		timeMs: number;
		timeMode: 'per_test' | 'total';
		memoryMb: number;
		baseMemoryMb: number;
		outputKb: number;
	};
	comparison: { lenientWhitespace: boolean; floatAbs: number | null; floatRel: number | null };
	checker?: AgentProgram;
	/** Kattis interactor, for interactive problems. */
	interactor?: AgentProgram;
	tests: { ord: number; inputHash: string; answerHash: string }[];
	keepOutputBytes: number;
};

/** One piece of an interactive exchange: "s" is the submission's output, "i" the interactor's. */
export type Chunk = { from: 's' | 'i'; text: string };

export type AgentTestResult = {
	ord: number;
	verdict: string;
	timeMs: number;
	wallMs: number;
	memoryKb: number;
	exitCode: number;
	signal: number;
	slowerTimeMs?: number;
	skipped?: boolean;
	message?: string;
	output?: string;
	outputBytes: number;
	stderr?: string;
	outputTruncated?: boolean;
	/** Interactive problems, failing tests only. */
	transcript?: Chunk[];
	transcriptTruncated?: boolean;
};

export type JudgeResponse = {
	verdict: string;
	compile: { ok: boolean; output: string; timeMs: number };
	tests: AgentTestResult[];
	timeMs: number;
	memoryKb: number;
	forceHold: boolean;
	judgeMessage?: string;
	missing?: string[];
};

/**
 * One line of POST /judge's stream: "compiled" once the program built and the tests start, "test"
 * after each test, and "done" last with the whole result.
 */
export type JudgeEvent =
	| { event: 'compiled' }
	| { event: 'test'; ord: number; verdict: string; wallMs?: number }
	| { event: 'done'; result: JudgeResponse };

/** Runs nobody records: sample runs, custom input and test box queries. POST /run. */
export type RunRequest = {
	kind: 'standard' | 'interactive' | 'testbox';
	/** Unused for test box queries, which run `program`. */
	submission: AgentProgram;
	limits: JudgeRequest['limits'];
	comparison: JudgeRequest['comparison'];
	checker?: AgentProgram;
	interactor?: AgentProgram;
	/** The test box's hidden program. */
	program?: AgentProgram;
	inputs: { input?: string; inputHash?: string; answerHash?: string }[];
	keepOutputBytes: number;
};

export type RunResult = {
	/** Empty when the run was clean and there was no answer to check. */
	verdict: string;
	message?: string;
	timeMs: number;
	wallMs: number;
	memoryKb: number;
	exitCode: number;
	signal: number;
	stdout: string;
	stdoutBytes: number;
	stdoutTruncated?: boolean;
	stderr: string;
	transcript?: Chunk[];
	transcriptTruncated?: boolean;
};

export type RunResponse = {
	compile: { ok: boolean; output: string; timeMs: number };
	results: RunResult[];
	/** Something went wrong on our side. */
	error?: string;
	missing?: string[];
};

/** How much of a failing test's output is kept for the diff view. */
export const KEEP_OUTPUT_BYTES = 64 * 1024;
