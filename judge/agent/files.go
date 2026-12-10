package main

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"sync"
	"time"
)

var hashPattern = regexp.MustCompile(`^[0-9a-f]{64}$`)

// Files caches test data and problem programs by SHA-256, so each container downloads a problem's
// data once (PLAN.md section 4.1). When the cache grows past MaxBytes, the least recently used
// files go first.
type Files struct {
	Dir      string
	MaxBytes int64

	mu   sync.Mutex
	used map[string]time.Time
	// Files the current job needs. Never evicted while it runs.
	pinned map[string]bool
}

func NewFiles(dir string, maxBytes int64) (*Files, error) {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, err
	}
	return &Files{Dir: dir, MaxBytes: maxBytes, used: map[string]time.Time{}, pinned: map[string]bool{}}, nil
}

func (f *Files) Path(hash string) string { return filepath.Join(f.Dir, hash) }

// InBox is where a cached file shows up inside a box.
func (f *Files) InBox(hash string) string { return DataMount + "/" + hash }

func (f *Files) Has(hash string) bool {
	if !hashPattern.MatchString(hash) {
		return false
	}
	_, err := os.Stat(f.Path(hash))
	if err == nil {
		f.mu.Lock()
		f.used[hash] = time.Now()
		f.mu.Unlock()
	}
	return err == nil
}

// Missing lists the hashes not in the cache, without repeats.
func (f *Files) Missing(hashes []string) []string {
	seen := map[string]bool{}
	var out []string
	for _, h := range hashes {
		if h == "" || seen[h] {
			continue
		}
		seen[h] = true
		if !f.Has(h) {
			out = append(out, h)
		}
	}
	return out
}

var errHashMismatch = errors.New("the file doesn't match its hash")

// Put stores a file after checking its hash.
func (f *Files) Put(hash string, r io.Reader) error {
	if !hashPattern.MatchString(hash) {
		return errors.New("not a SHA-256 hash")
	}
	tmp, err := os.CreateTemp(f.Dir, ".upload-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	h := sha256.New()
	if _, err := io.Copy(io.MultiWriter(tmp, h), r); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	if hex.EncodeToString(h.Sum(nil)) != hash {
		return errHashMismatch
	}
	// Readable by every box user, writable by nobody but the agent.
	if err := os.Chmod(tmp.Name(), 0o644); err != nil {
		return err
	}
	if err := os.Rename(tmp.Name(), f.Path(hash)); err != nil {
		return err
	}
	f.mu.Lock()
	f.used[hash] = time.Now()
	f.mu.Unlock()
	f.evict()
	return nil
}

func (f *Files) Pin(hashes []string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.pinned = map[string]bool{}
	for _, h := range hashes {
		f.pinned[h] = true
	}
}

func (f *Files) evict() {
	entries, err := os.ReadDir(f.Dir)
	if err != nil {
		return
	}
	type file struct {
		name string
		size int64
		used time.Time
	}
	var files []file
	var total int64
	f.mu.Lock()
	defer f.mu.Unlock()
	for _, e := range entries {
		info, err := e.Info()
		if err != nil || !hashPattern.MatchString(e.Name()) {
			continue
		}
		used, ok := f.used[e.Name()]
		if !ok {
			used = info.ModTime()
		}
		files = append(files, file{e.Name(), info.Size(), used})
		total += info.Size()
	}
	if total <= f.MaxBytes {
		return
	}
	sort.Slice(files, func(i, j int) bool { return files[i].used.Before(files[j].used) })
	for _, x := range files {
		if total <= f.MaxBytes {
			break
		}
		if f.pinned[x.name] {
			continue
		}
		if os.Remove(f.Path(x.name)) == nil {
			total -= x.size
			delete(f.used, x.name)
		}
	}
}
