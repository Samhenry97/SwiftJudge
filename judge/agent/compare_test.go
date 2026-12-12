package main

import (
	"bytes"
	"runtime"
	"testing"
)

func f(v float64) *float64 { return &v }

func TestCompare(t *testing.T) {
	lenient := Comparison{LenientWhitespace: true}
	strict := Comparison{LenientWhitespace: false}
	floats := Comparison{LenientWhitespace: true, FloatAbs: f(1e-6), FloatRel: f(1e-6)}

	cases := []struct {
		name      string
		want, got string
		c         Comparison
		verdict   string
		hold      bool
	}{
		{"exact", "1 2\n3\n", "1 2\n3\n", lenient, "AC", false},
		{"exact, strict", "1 2\n3\n", "1 2\n3\n", strict, "AC", false},
		{"CRLF", "1 2\n3\n", "1 2\r\n3\r\n", lenient, "AC", false},
		{"trailing spaces", "1 2\n3\n", "1 2  \n3\t\n", lenient, "AC", false},
		{"missing final newline", "1 2\n3\n", "1 2\n3", lenient, "AC", false},
		{"trailing blank lines", "1 2\n3\n", "1 2\n3\n\n\n", lenient, "AC", false},
		{"trailing spaces, strict", "1 2\n3\n", "1 2 \n3\n", strict, "PE", false},
		{"CRLF, strict", "1\n", "1\r\n", strict, "PE", false},
		{"double space inside a line", "1 2\n", "1  2\n", lenient, "PE", false},
		{"different line breaks", "1 2\n3\n", "1\n2 3\n", lenient, "PE", false},
		{"leading space", "1 2\n", " 1 2\n", lenient, "PE", false},
		{"prompt before answer", "42\n", "Enter n: 42\n", lenient, "PE", true},
		{"debug line after answer", "1\n2\n", "1\n2\ndebug: x=5\n", lenient, "PE", true},
		{"extra numbers only", "5\n", "1 2 3 4 5\n", lenient, "WA", false},
		{"wrong number", "42\n", "43\n", lenient, "WA", false},
		{"missing output", "42\n", "", lenient, "WA", false},
		{"empty answer, empty output", "", "", lenient, "AC", false},
		{"empty answer, blank output", "", "\n\n", lenient, "AC", false},
		{"case differs", "YES\n", "yes\n", lenient, "WA", false},
		{"UTF-8 kept", "café\n", "café\n", lenient, "AC", false},
		{"UTF-8 differs", "café\n", "cafe\n", lenient, "WA", false},
		{"UTF-8 not replaced", "é\n", "?\n", lenient, "WA", false},
		{"floats within tolerance", "0.333333\n", "0.3333333333\n", floats, "AC", false},
		{"floats outside tolerance", "0.333333\n", "0.334\n", floats, "WA", false},
		{"floats exact without tolerance", "0.333333\n", "0.3333333333\n", lenient, "WA", false},
		{"floats, words must match", "x 1.0\n", "y 1.0\n", floats, "WA", false},
		{"floats, spacing still matters", "1.0 2.0\n", "1.0  2.0\n", floats, "PE", false},
		{"floats, line breaks still matter", "1.0 2.0\n", "1.0\n2.0\n", floats, "PE", false},
		{"floats, relative on big numbers", "1000000\n", "1000000.5\n", floats, "AC", false},
		{"floats, NaN never matches", "1\n", "nan\n", floats, "WA", false},
		{"floats, integer vs float", "2\n", "2.0000000001\n", floats, "AC", false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			r := Compare([]byte(tc.want), []byte(tc.got), tc.c)
			if r.Verdict != tc.verdict || r.ForceHold != tc.hold {
				t.Fatalf("got %s (hold %v, %q), want %s (hold %v)", r.Verdict, r.ForceHold, r.Message, tc.verdict, tc.hold)
			}
		})
	}
}

func TestFloatAbsOnly(t *testing.T) {
	c := Comparison{FloatAbs: f(0.01)}
	if Compare([]byte("1.00\n"), []byte("1.009\n"), c).Verdict != "AC" {
		t.Fatal("within absolute tolerance should pass")
	}
	if Compare([]byte("1000\n"), []byte("1000.1\n"), c).Verdict != "WA" {
		t.Fatal("no relative tolerance set, so 0.1 off should fail")
	}
}

func TestFirstDifferenceMessage(t *testing.T) {
	r := Compare([]byte("1 2 3\n"), []byte("1 5 3\n"), Comparison{LenientWhitespace: true})
	if r.Message != `Token 2: expected "2", got "5".` {
		t.Fatalf("message %q", r.Message)
	}
}

// A big wrong output used to be split into slices of lines and tokens, 24 bytes for each, and 64
// MB of "1\n" ran the agent out of its 3 GiB. Comparing must not allocate per line or token.
func TestCompareDoesNotAllocatePerToken(t *testing.T) {
	const size = 8 << 20
	cases := []struct {
		name      string
		want, got []byte
		c         Comparison
	}{
		{"lines", []byte("2\n"), bytes.Repeat([]byte("1\n"), size/2), Comparison{}},
		{"blank lines", []byte("2\n"), bytes.Repeat([]byte("\n"), size), Comparison{}},
		{"carriage returns", []byte("2\n"), bytes.Repeat([]byte("\r"), size), Comparison{}},
		{"tokens", bytes.Repeat([]byte("1 "), size/2), append(bytes.Repeat([]byte("1 "), size/2-1), "x2"...), Comparison{}},
		{"floats", []byte("2\n"), bytes.Repeat([]byte("1\n"), size/2), Comparison{FloatAbs: f(1e-6)}},
		{"extra text", []byte("1\n"), append(bytes.Repeat([]byte("1 "), size/2), "x"...), Comparison{}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var before, after runtime.MemStats
			runtime.ReadMemStats(&before)
			Compare(tc.want, tc.got, tc.c)
			runtime.ReadMemStats(&after)
			// Float mode parses each token through a short-lived string, so allow for that.
			limit := uint64(1 << 20)
			if tc.c.FloatAbs != nil {
				limit = 64 << 20
			}
			if n := after.TotalAlloc - before.TotalAlloc; n > limit {
				t.Fatalf("allocated %d MB comparing %d MB", n>>20, len(tc.got)>>20)
			}
		})
	}
}
