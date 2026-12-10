/**
 * What the JudgeSlot Durable Object sends the judge agent and gets back. The Go side is
 * judge/agent/protocol.go. Keep the two in step.
 */

export type AgentProgram = {
	sourceName: string;
	/** Inline source, for submissions. */
	source?: string;
	/** Cached blob, for checkers and other problem programs. */
	sourceHash?: string;
	extraFiles?: { name: string; hash: string }[];
	compileCmd: string[] | null;
	runCmd: string[];
	maxProcesses: number;
};

export type JudgeRequest = {
	/** Only "standard" for now. Interactive and test box problems arrive in step 7. */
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
	tests: { ord: number; inputHash: string; answerHash: string }[];
	keepOutputBytes: number;
};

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

/** How much of a failing test's output is kept for the diff view. */
export const KEEP_OUTPUT_BYTES = 64 * 1024;
