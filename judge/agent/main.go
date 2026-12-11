// The SwiftJudge judge agent (PLAN.md section 4.1). It runs in the judge container, listens on
// :8080, and judges one submission at a time inside isolate. The JudgeSlot Durable Object drives
// it. The container has no internet, so the slot pushes test data in and the agent caches it by
// hash.
//
//	GET  /health          ok, plus whether a job is running
//	POST /files/missing   {"hashes": [...]} -> {"missing": [...]}
//	PUT  /files/<hash>    store a file, checked against its hash
//	POST /judge           JudgeRequest -> JudgeResponse
//	POST /run             RunRequest -> RunResponse (sample runs, custom input, test box queries)
package main

import (
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
)

const maxUpload = 512 << 20

func main() {
	root := envOr("JUDGE_ROOT", "/var/judge")
	cacheMb, _ := strconv.Atoi(envOr("JUDGE_CACHE_MB", "3072"))
	files, err := NewFiles(root+"/cache", int64(cacheMb)<<20)
	if err != nil {
		log.Fatal(err)
	}
	for _, d := range []string{root + "/work", root + "/programs"} {
		if err := os.MkdirAll(d, 0o755); err != nil {
			log.Fatal(err)
		}
	}
	j := &Judge{
		SB:          &Isolate{DataDir: files.Dir},
		Files:       files,
		WorkDir:     root + "/work",
		ProgramsDir: root + "/programs",
	}
	addr := envOr("JUDGE_ADDR", ":8080")
	log.Printf("judge agent listening on %s", addr)
	log.Fatal(http.ListenAndServe(addr, newServer(j)))
}

func envOr(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}

func newServer(j *Judge) http.Handler {
	var mu sync.Mutex
	var busy atomic.Bool
	mux := http.NewServeMux()

	mux.HandleFunc("GET /health", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, 200, map[string]any{"ok": true, "busy": busy.Load()})
	})

	mux.HandleFunc("POST /files/missing", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Hashes []string `json:"hashes"`
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(&body); err != nil {
			writeJSON(w, 400, map[string]string{"error": err.Error()})
			return
		}
		missing := j.Files.Missing(body.Hashes)
		if missing == nil {
			missing = []string{}
		}
		writeJSON(w, 200, map[string]any{"missing": missing})
	})

	mux.HandleFunc("PUT /files/{hash}", func(w http.ResponseWriter, r *http.Request) {
		hash := r.PathValue("hash")
		err := j.Files.Put(hash, http.MaxBytesReader(w, r.Body, maxUpload))
		if errors.Is(err, errHashMismatch) {
			writeJSON(w, 422, map[string]string{"error": err.Error()})
			return
		}
		if err != nil {
			writeJSON(w, 500, map[string]string{"error": err.Error()})
			return
		}
		writeJSON(w, 200, map[string]bool{"ok": true})
	})

	mux.HandleFunc("POST /judge", func(w http.ResponseWriter, r *http.Request) {
		var req JudgeRequest
		dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4<<20))
		if err := dec.Decode(&req); err != nil {
			writeJSON(w, 400, map[string]string{"error": err.Error()})
			return
		}
		if err := validate(req); err != nil {
			writeJSON(w, 400, map[string]string{"error": err.Error()})
			return
		}
		// One submission at a time, on this container's one vCPU.
		if !mu.TryLock() {
			writeJSON(w, 409, map[string]string{"error": "already judging"})
			return
		}
		defer mu.Unlock()
		busy.Store(true)
		defer busy.Store(false)
		// Newline-delimited JSON, flushed after every line, so the slot sees each test as it ends.
		w.Header().Set("content-type", "application/x-ndjson")
		w.WriteHeader(200)
		enc := json.NewEncoder(w)
		flusher, _ := w.(http.Flusher)
		send := func(e ProgressEvent) {
			_ = enc.Encode(e)
			if flusher != nil {
				flusher.Flush()
			}
		}
		res := j.RunWithProgress(req, send)
		send(ProgressEvent{Event: "done", Result: &res})
	})

	mux.HandleFunc("POST /run", func(w http.ResponseWriter, r *http.Request) {
		var req RunRequest
		dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8<<20))
		if err := dec.Decode(&req); err != nil {
			writeJSON(w, 400, map[string]string{"error": err.Error()})
			return
		}
		if err := validateRun(req); err != nil {
			writeJSON(w, 400, map[string]string{"error": err.Error()})
			return
		}
		if !mu.TryLock() {
			writeJSON(w, 409, map[string]string{"error": "already judging"})
			return
		}
		defer mu.Unlock()
		busy.Store(true)
		defer busy.Store(false)
		writeJSON(w, 200, j.RunOnce(req))
	})
	return mux
}

func validSubmission(s Program) error {
	if s.SourceName == "" || strings.ContainsAny(s.SourceName, "/\\") || strings.HasPrefix(s.SourceName, ".") {
		return errors.New("bad source name")
	}
	if len(s.RunCmd) == 0 {
		return errors.New("no run command")
	}
	return nil
}

// validProgram checks a problem's own program: a checker, interactor or test box program.
func validProgram(p *Program, what string) error {
	if p == nil {
		return nil
	}
	if p.SourceName == "" || strings.ContainsAny(p.SourceName, "/\\") || len(p.RunCmd) == 0 {
		return errors.New("bad " + what)
	}
	if !hashPattern.MatchString(p.SourceHash) {
		return errors.New("bad " + what + " hash")
	}
	for _, f := range p.ExtraFiles {
		if !hashPattern.MatchString(f.Hash) {
			return errors.New("bad " + what + " file hash")
		}
	}
	return nil
}

func validLimits(l Limits, keep int) error {
	if l.TimeMs <= 0 || l.TimeMs > 120_000 || l.MemoryMb <= 0 || l.MemoryMb > 4096 || l.OutputKb <= 0 || l.OutputKb > 1<<17 {
		return errors.New("limits out of range")
	}
	if keep < 0 || keep > 1<<20 {
		return errors.New("keepOutputBytes out of range")
	}
	return nil
}

func validate(req JudgeRequest) error {
	if err := validSubmission(req.Submission); err != nil {
		return err
	}
	if err := validLimits(req.Limits, req.KeepOutputBytes); err != nil {
		return err
	}
	if err := validProgram(req.Checker, "checker"); err != nil {
		return err
	}
	if err := validProgram(req.Interactor, "interactor"); err != nil {
		return err
	}
	for _, t := range req.Tests {
		if !hashPattern.MatchString(t.InputHash) || !hashPattern.MatchString(t.AnswerHash) {
			return errors.New("bad test hash")
		}
	}
	return nil
}

func validateRun(req RunRequest) error {
	if req.Kind != "testbox" {
		if err := validSubmission(req.Submission); err != nil {
			return err
		}
	}
	if err := validLimits(req.Limits, req.KeepOutputBytes); err != nil {
		return err
	}
	for what, p := range map[string]*Program{"checker": req.Checker, "interactor": req.Interactor, "test box program": req.Program} {
		if err := validProgram(p, what); err != nil {
			return err
		}
	}
	if len(req.Inputs) == 0 || len(req.Inputs) > MaxRunInputs {
		return errors.New("between 1 and 20 inputs")
	}
	for _, in := range req.Inputs {
		if in.Input == "" && in.InputHash != "" && !hashPattern.MatchString(in.InputHash) {
			return errors.New("bad input hash")
		}
		if in.AnswerHash != "" && !hashPattern.MatchString(in.AnswerHash) {
			return errors.New("bad answer hash")
		}
	}
	return nil
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("content-type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}
