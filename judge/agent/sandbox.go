package main

import (
	"bufio"
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

// RunSpec is one run inside a box. Paths for Stdin, Stdout and Stderr are as the program sees
// them: relative to the box, or under /data for cached files.
type RunSpec struct {
	Box            int
	Argv           []string
	Stdin          string
	Stdout         string
	Stderr         string
	StderrToStdout bool
	TimeMs         int
	ExtraMs        int
	WallMs         int
	MemoryKb       int
	FsizeKb        int
	Processes      int
}

// Sandbox runs programs in isolated boxes. Isolate is the real one; tests use a fake.
type Sandbox interface {
	// Init makes a fresh, empty box and returns its directory on the host.
	Init(box int) (string, error)
	Cleanup(box int)
	Run(spec RunSpec) (Meta, error)
	// Owner is the user and group files in the box must belong to.
	Owner(box int) (uid, gid int)
	// Start runs a program with the given files as its stdin and stdout, for interactive
	// problems. Leave Stdin and Stdout empty in the spec.
	Start(spec RunSpec, stdin, stdout *os.File) (Proc, error)
}

// Proc is a program started with Sandbox.Start.
type Proc interface {
	Wait() (Meta, error)
}

// DataDir is where cached test files live, mounted read-only at /data in every box.
const DataMount = "/data"

var sandboxEnv = []string{
	"PATH=/usr/local/bin:/usr/bin:/bin",
	"HOME=/tmp",
	"LANG=C.UTF-8",
	"DOTNET_ROOT=/usr/local/dotnet",
	"DOTNET_CLI_TELEMETRY_OPTOUT=1",
	"DOTNET_NOLOGO=1",
	"DOTNET_gcServer=0",
	"DOTNET_TieredPGO=0",
	// .NET maps JIT code twice through a memfd by default, which RLIMIT_FSIZE stops.
	"DOTNET_EnableWriteXorExecute=0",
}

type Isolate struct {
	DataDir string
}

func (s *Isolate) Init(box int) (string, error) {
	s.Cleanup(box)
	out, err := exec.Command("isolate", "--cg", "-b", strconv.Itoa(box), "--init").CombinedOutput()
	if err != nil {
		return "", fmt.Errorf("isolate --init: %v: %s", err, strings.TrimSpace(string(out)))
	}
	return filepath.Join(strings.TrimSpace(string(out)), "box"), nil
}

func (s *Isolate) Cleanup(box int) {
	_ = exec.Command("isolate", "--cg", "-b", strconv.Itoa(box), "--cleanup").Run()
}

// Owner follows isolate's config: first_uid and first_gid plus the box number.
func (s *Isolate) Owner(box int) (int, int) {
	return 60000 + box, 60000 + box
}

func (s *Isolate) Run(spec RunSpec) (Meta, error) {
	args, metaPath := s.args(spec)
	ctx, cancel := context.WithTimeout(context.Background(), time.Duration(spec.WallMs+30_000)*time.Millisecond)
	defer cancel()
	cmd := exec.CommandContext(ctx, "isolate", args...)
	out, err := cmd.CombinedOutput()
	return finish(metaPath, err, out)
}

type isolateProc struct {
	cmd      *exec.Cmd
	cancel   context.CancelFunc
	metaPath string
	out      *strings.Builder
}

func (s *Isolate) Start(spec RunSpec, stdin, stdout *os.File) (Proc, error) {
	args, metaPath := s.args(spec)
	ctx, cancel := context.WithTimeout(context.Background(), time.Duration(spec.WallMs+30_000)*time.Millisecond)
	cmd := exec.CommandContext(ctx, "isolate", args...)
	out := &strings.Builder{}
	cmd.Stdin, cmd.Stdout, cmd.Stderr = stdin, stdout, out
	if err := cmd.Start(); err != nil {
		cancel()
		return nil, fmt.Errorf("isolate: %v", err)
	}
	return &isolateProc{cmd: cmd, cancel: cancel, metaPath: metaPath, out: out}, nil
}

func (p *isolateProc) Wait() (Meta, error) {
	defer p.cancel()
	err := p.cmd.Wait()
	return finish(p.metaPath, err, []byte(p.out.String()))
}

func finish(metaPath string, err error, out []byte) (Meta, error) {
	meta, metaErr := parseMeta(metaPath)
	if metaErr != nil {
		// No meta file means isolate itself failed, not the program.
		if err != nil {
			return Meta{}, fmt.Errorf("isolate: %v: %s", err, strings.TrimSpace(string(out)))
		}
		return Meta{}, metaErr
	}
	return meta, nil
}

func (s *Isolate) args(spec RunSpec) ([]string, string) {
	metaPath := fmt.Sprintf("/tmp/meta-%d", spec.Box)
	_ = os.Remove(metaPath)
	args := []string{
		"--cg", "-b", strconv.Itoa(spec.Box), "-M", metaPath,
		"--cg-mem=" + strconv.Itoa(spec.MemoryKb),
		"--time=" + secs(spec.TimeMs),
		"--extra-time=" + secs(spec.ExtraMs),
		"--wall-time=" + secs(spec.WallMs),
		"--fsize=" + strconv.Itoa(spec.FsizeKb),
		"--open-files=512",
		"--dir=" + DataMount + "=" + s.DataDir,
		"--dir=/etc",
	}
	if spec.Processes > 0 {
		args = append(args, "--processes="+strconv.Itoa(spec.Processes))
	} else {
		args = append(args, "--processes")
	}
	for _, e := range sandboxEnv {
		args = append(args, "-E", e)
	}
	if spec.Stdin != "" {
		args = append(args, "-i", spec.Stdin)
	}
	if spec.Stdout != "" {
		args = append(args, "-o", spec.Stdout)
	}
	if spec.StderrToStdout {
		args = append(args, "--stderr-to-stdout")
	} else if spec.Stderr != "" {
		args = append(args, "-r", spec.Stderr)
	}
	args = append(args, "--run", "--")
	args = append(args, resolveCommand(spec.Argv)...)
	return args, metaPath
}

// isolate runs argv[0] as given, without searching PATH. Boxes see the same /usr and /bin as the
// agent, so a bare command name is looked up here.
var sandboxPath = []string{"/usr/local/bin", "/usr/bin", "/bin"}

func resolveCommand(argv []string) []string {
	if len(argv) == 0 || strings.Contains(argv[0], "/") {
		return argv
	}
	for _, dir := range sandboxPath {
		p := filepath.Join(dir, argv[0])
		if info, err := os.Stat(p); err == nil && !info.IsDir() && info.Mode()&0o111 != 0 {
			return append([]string{p}, argv[1:]...)
		}
	}
	return argv
}

func secs(ms int) string {
	return strconv.FormatFloat(float64(ms)/1000, 'f', 3, 64)
}

func parseMeta(path string) (Meta, error) {
	f, err := os.Open(path)
	if err != nil {
		return Meta{}, err
	}
	defer f.Close()
	var m Meta
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		k, v, ok := strings.Cut(sc.Text(), ":")
		if !ok {
			continue
		}
		switch k {
		case "time":
			m.TimeMs = msOf(v)
		case "time-wall":
			m.WallMs = msOf(v)
		case "cg-mem":
			m.MemoryKb, _ = strconv.Atoi(v)
		case "max-rss":
			if m.MemoryKb == 0 {
				m.MemoryKb, _ = strconv.Atoi(v)
			}
		case "exitcode":
			m.ExitCode, _ = strconv.Atoi(v)
		case "exitsig":
			m.Signal, _ = strconv.Atoi(v)
		case "status":
			m.Status = v
		case "killed":
			m.Killed = v == "1"
		case "cg-oom-killed":
			m.OOM = v == "1"
		case "message":
			m.Message = v
		}
	}
	return m, sc.Err()
}

func msOf(v string) int {
	f, _ := strconv.ParseFloat(v, 64)
	return int(f*1000 + 0.5)
}
