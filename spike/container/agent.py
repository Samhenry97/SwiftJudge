"""Spike judge agent. Listens on :8080 and runs code inside isolate.

GET  /health  -> ok
GET  /probe   -> what the container can do: kernel, CPU, cgroups, namespaces, seccomp, isolate
POST /run     -> {lang, source, input, limits, repeat}: compile once, run `repeat` times

One box at a time (box 0), guarded by a lock. The real agent will be written in Go.
"""

import json
import os
import socket
import subprocess
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

BOX = "0"
LOCK = threading.Lock()
PATH_ENV = "PATH=/usr/local/bin:/usr/bin:/bin"
HEAD = 4096


def sh(cmd, timeout=20):
    """Run a shell command and return its combined output and exit code."""
    try:
        p = subprocess.run(cmd, shell=True, capture_output=True, text=True, timeout=timeout)
        return {"code": p.returncode, "out": (p.stdout + p.stderr).strip()[:HEAD]}
    except subprocess.TimeoutExpired:
        return {"code": None, "out": "timed out"}


def read(path, limit=HEAD):
    try:
        with open(path, "rb") as f:
            return f.read(limit).decode("utf-8", "replace")
    except OSError as e:
        return f"<{e}>"


def status_lines(*keys):
    out = {}
    for line in read("/proc/self/status", 100_000).splitlines():
        k, _, v = line.partition(":")
        if k in keys:
            out[k] = v.strip()
    return out


def can_connect(host, port):
    try:
        with socket.create_connection((host, port), timeout=3):
            return "connected"
    except OSError as e:
        return f"failed: {e}"


def probe():
    cpuinfo = read("/proc/cpuinfo", 200_000)
    models = sorted({l.split(":", 1)[1].strip() for l in cpuinfo.splitlines() if l.startswith("model name")})
    meminfo = {l.split(":")[0]: l.split(":")[1].strip() for l in read("/proc/meminfo", 10_000).splitlines()}
    cg = "/sys/fs/cgroup"
    return {
        "kernel": sh("uname -a")["out"],
        "nproc": os.cpu_count(),
        "cpuModels": models,
        "memTotal": meminfo.get("MemTotal"),
        "swap": read("/proc/swaps"),
        "disk": sh("df -h / /tmp")["out"],
        "process": status_lines("CapEff", "Seccomp", "NoNewPrivs", "Uid"),
        "cgroup": {
            "self": read("/proc/self/cgroup"),
            "controllers": read(f"{cg}/cgroup.controllers"),
            "rootSubtree": read(f"{cg}/cgroup.subtree_control"),
            "isolateSubtree": read(f"{cg}/isolate/cgroup.subtree_control"),
            "agentCpuMax": read(f"{cg}/agent/cpu.max"),
            "rootCpuMax": read(f"{cg}/cpu.max"),
            "cpusetEffective": read(f"{cg}/cpuset.cpus.effective"),
            "memoryMax": read(f"{cg}/agent/memory.max"),
        },
        "namespaces": {
            "user": sh("unshare --user --map-root-user true"),
            "netPidMount": sh("unshare --net --pid --fork --mount true"),
        },
        "outboundFromContainer": can_connect("1.1.1.1", 80),
        "isolate": {
            "commit": read("/usr/local/etc/isolate-commit").strip(),
            "version": sh("isolate --version")["out"],
            "checkConfig": sh("isolate --check-config"),
            "init": sh(f"isolate --cg -b 9 --init && isolate --cg -b 9 --cleanup"),
        },
        "setupLog": read("/var/log/setup.log", 20_000),
    }


def parse_meta(path):
    meta = {}
    for line in read(path, 10_000).splitlines():
        k, _, v = line.partition(":")
        if k:
            meta[k] = v
    return meta


def isolate_run(args, limits, meta_path):
    cmd = [
        "isolate", "--cg", "-b", BOX, "-M", meta_path,
        f"--cg-mem={limits['memMb'] * 1024}",
        f"--time={limits['cpu']}",
        "--extra-time=0.5",
        f"--wall-time={limits['wall']}",
        f"--fsize={limits['fsizeKb']}",
        "-E", PATH_ENV,
    ]
    procs = limits.get("procs")
    cmd.append(f"--processes={procs}" if procs else "--processes")
    cmd += args
    p = subprocess.run(cmd, capture_output=True, text=True, timeout=limits["wall"] + 30)
    return p.returncode, p.stderr.strip()[:HEAD]


def run_job(job):
    lang = job.get("lang", "c")
    limits = job["limits"]
    repeat = max(1, min(int(job.get("repeat", 1)), 50))

    with LOCK:
        subprocess.run(["isolate", "--cg", "-b", BOX, "--cleanup"], capture_output=True)
        init = subprocess.run(["isolate", "--cg", "-b", BOX, "--init"], capture_output=True, text=True)
        if init.returncode != 0:
            return {"error": "isolate --init failed", "stderr": init.stderr}
        box = os.path.join(init.stdout.strip(), "box")

        def put(name, text):
            path = os.path.join(box, name)
            with open(path, "w") as f:
                f.write(text)
            # Box files belong to the box's user, not root.
            st = os.stat(box)
            os.chown(path, st.st_uid, st.st_gid)
            os.chmod(path, 0o666)

        put("input.txt", job.get("input", ""))
        result = {"compile": None, "runs": []}

        if lang == "c":
            put("main.c", job["source"])
            compile_limits = {"memMb": 1024, "cpu": 20, "wall": 30, "fsizeKb": 262144, "procs": None}
            code, err = isolate_run(
                ["-r", "compile.txt", "--run", "--", "/usr/bin/gcc", "-O2", "-o", "main", "main.c", "-lm"],
                compile_limits,
                "/tmp/meta-compile",
            )
            meta = parse_meta("/tmp/meta-compile")
            failed = code != 0
            result["compile"] = {
                "failed": failed,
                "meta": meta,
                "stderr": read(os.path.join(box, "compile.txt")) + ("\n" + err if failed else ""),
            }
            if failed:
                return result
            argv = ["./main"]
        elif lang == "py":
            put("main.py", job["source"])
            argv = ["/usr/bin/python3", "main.py"]
        else:
            return {"error": f"unknown lang {lang}"}

        for _ in range(repeat):
            code, err = isolate_run(
                ["-i", "input.txt", "-o", "stdout.txt", "-r", "stderr.txt", "--run", "--"] + argv,
                limits,
                "/tmp/meta-run",
            )
            stdout_path = os.path.join(box, "stdout.txt")
            result["runs"].append({
                "isolateExit": code,
                "isolateStderr": err,
                "meta": parse_meta("/tmp/meta-run"),
                "stdout": read(stdout_path),
                "stdoutBytes": os.path.getsize(stdout_path) if os.path.exists(stdout_path) else 0,
                "stderr": read(os.path.join(box, "stderr.txt")),
            })

        subprocess.run(["isolate", "--cg", "-b", BOX, "--cleanup"], capture_output=True)
        return result


class Handler(BaseHTTPRequestHandler):
    def send_json(self, code, data):
        body = json.dumps(data).encode()
        self.send_response(code)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/health":
            self.send_json(200, {"ok": True})
        elif self.path == "/probe":
            self.send_json(200, probe())
        else:
            self.send_json(404, {"error": "not found"})

    def do_POST(self):
        if self.path != "/run":
            return self.send_json(404, {"error": "not found"})
        try:
            job = json.loads(self.rfile.read(int(self.headers.get("content-length", 0))))
            self.send_json(200, run_job(job))
        except Exception as e:  # Spike: report everything back instead of crashing.
            self.send_json(500, {"error": repr(e)})

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    ThreadingHTTPServer(("0.0.0.0", 8080), Handler).serve_forever()
