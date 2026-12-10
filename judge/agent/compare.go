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

// tokens splits on ASCII whitespace only. Every other byte, UTF-8 or not, stays in its token.
func tokens(b []byte) [][]byte {
	var out [][]byte
	i := 0
	for i < len(b) {
		for i < len(b) && isSpace(b[i]) {
			i++
		}
		start := i
		for i < len(b) && !isSpace(b[i]) {
			i++
		}
		if i > start {
			out = append(out, b[start:i])
		}
	}
	return out
}

// normalizeLines turns CRLF and lone CR into LF, strips trailing spaces and tabs from each line,
// and drops trailing blank lines.
func normalizeLines(b []byte) [][]byte {
	b = bytes.ReplaceAll(b, []byte("\r\n"), []byte("\n"))
	b = bytes.ReplaceAll(b, []byte("\r"), []byte("\n"))
	lines := bytes.Split(b, []byte("\n"))
	for i, l := range lines {
		lines[i] = bytes.TrimRight(l, " \t\v\f")
	}
	for len(lines) > 0 && len(lines[len(lines)-1]) == 0 {
		lines = lines[:len(lines)-1]
	}
	return lines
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

func tokensEqual(want, got [][]byte, eq tokenEq) bool {
	if len(want) != len(got) {
		return false
	}
	for i := range want {
		if !eq(want[i], got[i]) {
			return false
		}
	}
	return true
}

func linesEqual(want, got [][]byte, eq tokenEq, exactLines bool) bool {
	if len(want) != len(got) {
		return false
	}
	for i := range want {
		if exactLines {
			if !bytes.Equal(want[i], got[i]) {
				return false
			}
			continue
		}
		if !tokensEqual(tokens(want[i]), tokens(got[i]), eq) {
			return false
		}
		// Inside a line, float mode only forgives the numbers, not the spacing.
		if !sameSpacing(want[i], got[i]) {
			return false
		}
	}
	return true
}

// sameSpacing checks the whitespace runs between tokens are identical.
func sameSpacing(a, b []byte) bool {
	return bytes.Equal(spacing(a), spacing(b))
}

func spacing(b []byte) []byte {
	// Each token becomes one 'x', and whitespace stays as it is.
	var out []byte
	prevSpace := true
	for _, c := range b {
		if isSpace(c) {
			out = append(out, c)
			prevSpace = true
		} else if prevSpace {
			out = append(out, 'x')
			prevSpace = false
		}
	}
	return out
}

// subsequence reports whether want appears in order inside got, with at least one extra token
// that has a letter in it. That's the shape of a leftover prompt or a debug line. Extra numbers
// alone usually mean a wrong answer, so they don't count.
func subsequence(want, got [][]byte, eq tokenEq) bool {
	if len(want) == 0 || len(got) <= len(want) {
		return false
	}
	j := 0
	extraText := false
	for _, g := range got {
		if j < len(want) && eq(want[j], g) {
			j++
			continue
		}
		if hasLetter(g) {
			extraText = true
		}
	}
	return j == len(want) && extraText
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
	if useFloat && linesEqual(bytes.Split(want, []byte("\n")), bytes.Split(got, []byte("\n")), eq, false) {
		return CompareResult{Verdict: "AC"}
	}

	// 2. Same after normalising line endings, trailing spaces and trailing blank lines. With float
	// tolerance, numbers on each line may differ within it.
	wl, gl := normalizeLines(want), normalizeLines(got)
	if linesEqual(wl, gl, eq, !useFloat) {
		if c.LenientWhitespace {
			return CompareResult{Verdict: "AC"}
		}
		return CompareResult{Verdict: "PE", Message: "Differs only in line endings or trailing whitespace."}
	}

	// 3. Same tokens once all whitespace is collapsed.
	wt, gt := tokens(want), tokens(got)
	if tokensEqual(wt, gt, eq) {
		return CompareResult{Verdict: "PE", Message: "Right tokens, different whitespace."}
	}

	// 4. The expected tokens in order, with extra text around them.
	if subsequence(wt, gt, eq) {
		return CompareResult{
			Verdict:   "PE",
			ForceHold: true,
			Message:   "The expected answer is there, with extra text around it.",
		}
	}

	// 5. Anything else.
	return CompareResult{Verdict: "WA", Message: firstDifference(wt, gt, eq)}
}

func firstDifference(want, got [][]byte, eq tokenEq) string {
	for i := 0; i < len(want) && i < len(got); i++ {
		if !eq(want[i], got[i]) {
			return "Token " + strconv.Itoa(i+1) + ": expected " + quote(want[i]) + ", got " + quote(got[i]) + "."
		}
	}
	if len(got) < len(want) {
		return "Output ends after " + strconv.Itoa(len(got)) + " tokens. Expected " + strconv.Itoa(len(want)) + "."
	}
	return "Output has " + strconv.Itoa(len(got)) + " tokens. Expected " + strconv.Itoa(len(want)) + "."
}

func quote(b []byte) string {
	if len(b) > 40 {
		b = append(append([]byte{}, b[:40]...), "..."...)
	}
	return strconv.Quote(string(b))
}
