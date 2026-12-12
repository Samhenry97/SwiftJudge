package main

import (
	"bytes"
	"math"
	"strconv"
)

// CompareResult is the outcome of comparing a program's output with the expected answer
// (PLAN.md section 4.4).
type CompareResult struct {
	Verdict string // AC, PE or WA
	// Rule 4: the right tokens with extra text around them. Always held for a judge.
	ForceHold bool
	Message   string
}

func isSpace(b byte) bool {
	return b == ' ' || b == '\t' || b == '\n' || b == '\r' || b == '\v' || b == '\f'
}

// A tokenizer walks the tokens of b without collecting them. Tokens split on ASCII whitespace
// only. Every other byte, UTF-8 or not, stays in its token. Outputs can be 64 MB of one-byte
// tokens, and a slice of them would take 24 bytes each, enough to run the agent out of memory.
type tokenizer struct {
	b []byte
	i int
}

// next returns the next token, or nil at the end.
func (t *tokenizer) next() []byte {
	for t.i < len(t.b) && isSpace(t.b[t.i]) {
		t.i++
	}
	start := t.i
	for t.i < len(t.b) && !isSpace(t.b[t.i]) {
		t.i++
	}
	if t.i == start {
		return nil
	}
	return t.b[start:t.i]
}

// space returns the whitespace run before the next token.
func (t *tokenizer) space() []byte {
	start := t.i
	for t.i < len(t.b) && isSpace(t.b[t.i]) {
		t.i++
	}
	return t.b[start:t.i]
}

func countTokens(b []byte) int {
	t, n := tokenizer{b: b}, 0
	for t.next() != nil {
		n++
	}
	return n
}

// A lineReader walks lines without collecting them. Raw mode splits on LF only, like
// bytes.Split. Normal mode treats CRLF and lone CR as LF, strips trailing spaces and tabs from
// each line, and drops trailing blank lines.
type lineReader struct {
	b      []byte
	i      int
	normal bool
	done   bool
}

func rawLines(b []byte) *lineReader { return &lineReader{b: b} }

func normalLines(b []byte) *lineReader {
	// Trailing blank lines, and the last line's trailing spaces, are all whitespace.
	end := len(b)
	for end > 0 && isSpace(b[end-1]) {
		end--
	}
	return &lineReader{b: b[:end], normal: true, done: end == 0}
}

// next returns the next line and whether there was one.
func (r *lineReader) next() ([]byte, bool) {
	if r.done {
		return nil, false
	}
	start := r.i
	for r.i < len(r.b) && r.b[r.i] != '\n' && !(r.normal && r.b[r.i] == '\r') {
		r.i++
	}
	line := r.b[start:r.i]
	if r.i == len(r.b) {
		r.done = true
	} else {
		if r.b[r.i] == '\r' && r.i+1 < len(r.b) && r.b[r.i+1] == '\n' {
			r.i++
		}
		r.i++
	}
	if r.normal {
		line = bytes.TrimRight(line, " \t\v\f")
	}
	return line, true
}

type tokenEq func(want, got []byte) bool

func exactToken(want, got []byte) bool { return bytes.Equal(want, got) }

// floatToken accepts got if it's within the absolute or the relative tolerance of want. Tokens
// that aren't both numbers must match exactly.
func floatToken(abs, rel *float64) tokenEq {
	return func(want, got []byte) bool {
		if bytes.Equal(want, got) {
			return true
		}
		w, err1 := strconv.ParseFloat(string(want), 64)
		g, err2 := strconv.ParseFloat(string(got), 64)
		if err1 != nil || err2 != nil || math.IsNaN(w) || math.IsNaN(g) {
			return false
		}
		if math.IsInf(w, 0) || math.IsInf(g, 0) {
			return w == g
		}
		diff := math.Abs(w - g)
		// A little slack for the rounding in the subtraction itself.
		const eps = 1e-12
		if abs != nil && diff <= *abs+eps {
			return true
		}
		if rel != nil && diff <= *rel*math.Abs(w)+eps {
			return true
		}
		return false
	}
}

func tokensEqual(want, got []byte, eq tokenEq) bool {
	w, g := tokenizer{b: want}, tokenizer{b: got}
	for {
		a, b := w.next(), g.next()
		if a == nil || b == nil {
			return a == nil && b == nil
		}
		if !eq(a, b) {
			return false
		}
	}
}

func linesEqual(want, got *lineReader, eq tokenEq, exactLines bool) bool {
	for {
		a, okA := want.next()
		b, okB := got.next()
		if !okA || !okB {
			return okA == okB
		}
		if exactLines {
			if !bytes.Equal(a, b) {
				return false
			}
		} else if !sameLine(a, b, eq) {
			return false
		}
	}
}

// sameLine checks the tokens match and the whitespace between them is identical. Inside a line,
// float mode only forgives the numbers, not the spacing.
func sameLine(want, got []byte, eq tokenEq) bool {
	w, g := tokenizer{b: want}, tokenizer{b: got}
	for {
		if !bytes.Equal(w.space(), g.space()) {
			return false
		}
		a, b := w.next(), g.next()
		if a == nil || b == nil {
			return a == nil && b == nil
		}
		if !eq(a, b) {
			return false
		}
	}
}

// subsequence reports whether want appears in order inside got, with at least one extra token
// that has a letter in it. That's the shape of a leftover prompt or a debug line. Extra numbers
// alone usually mean a wrong answer, so they don't count.
func subsequence(want, got []byte, eq tokenEq) bool {
	nw := countTokens(want)
	if nw == 0 || countTokens(got) <= nw {
		return false
	}
	w, g := tokenizer{b: want}, tokenizer{b: got}
	next := w.next()
	extraText := false
	for t := g.next(); t != nil; t = g.next() {
		if next != nil && eq(next, t) {
			next = w.next()
			continue
		}
		if hasLetter(t) {
			extraText = true
		}
	}
	return next == nil && extraText
}

func hasLetter(b []byte) bool {
	for _, c := range b {
		if (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c >= 0x80 {
			return true
		}
	}
	return false
}

// Compare applies the rules in PLAN.md section 4.4, in order.
func Compare(want, got []byte, c Comparison) CompareResult {
	useFloat := c.FloatAbs != nil || c.FloatRel != nil
	eq := exactToken
	if useFloat {
		eq = floatToken(c.FloatAbs, c.FloatRel)
	}

	// 1. Exact match.
	if bytes.Equal(want, got) {
		return CompareResult{Verdict: "AC"}
	}

	// 1b. With float tolerance, the same layout with numbers within the tolerance.
	if useFloat && linesEqual(rawLines(want), rawLines(got), eq, false) {
		return CompareResult{Verdict: "AC"}
	}

	// 2. Same after normalising line endings, trailing spaces and trailing blank lines. With float
	// tolerance, numbers on each line may differ within it.
	if linesEqual(normalLines(want), normalLines(got), eq, !useFloat) {
		if c.LenientWhitespace {
			return CompareResult{Verdict: "AC"}
		}
		return CompareResult{Verdict: "PE", Message: "Differs only in line endings or trailing whitespace."}
	}

	// 3. Same tokens once all whitespace is collapsed.
	if tokensEqual(want, got, eq) {
		return CompareResult{Verdict: "PE", Message: "Right tokens, different whitespace."}
	}

	// 4. The expected tokens in order, with extra text around them.
	if subsequence(want, got, eq) {
		return CompareResult{
			Verdict:   "PE",
			ForceHold: true,
			Message:   "The expected answer is there, with extra text around it.",
		}
	}

	// 5. Anything else.
	return CompareResult{Verdict: "WA", Message: firstDifference(want, got, eq)}
}

func firstDifference(want, got []byte, eq tokenEq) string {
	w, g := tokenizer{b: want}, tokenizer{b: got}
	for i := 1; ; i++ {
		a, b := w.next(), g.next()
		if a == nil || b == nil {
			break
		}
		if !eq(a, b) {
			return "Token " + strconv.Itoa(i) + ": expected " + quote(a) + ", got " + quote(b) + "."
		}
	}
	nw, ng := countTokens(want), countTokens(got)
	if ng < nw {
		return "Output ends after " + strconv.Itoa(ng) + " tokens. Expected " + strconv.Itoa(nw) + "."
	}
	return "Output has " + strconv.Itoa(ng) + " tokens. Expected " + strconv.Itoa(nw) + "."
}

func quote(b []byte) string {
	if len(b) > 40 {
		b = append(append([]byte{}, b[:40]...), "..."...)
	}
	return strconv.Quote(string(b))
}
