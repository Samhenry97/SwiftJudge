# Containers spike results

Run on 2026-12-10. Raw output is in `results/`. Everything deployed for the spike (Worker, container application, registry image) was deleted afterwards.

## Verdict

Judging works in Cloudflare Containers. isolate gets the cgroups it needs, every limit holds, and CPU times are steady enough for normal contest time limits.

## Environment

| | |
|---|---|
| Kernel | 6.18 (`cloudflare-microvm`), x86_64 |
| CPU | AMD EPYC 9684X, 1 core visible on standard-2 |
| Memory | 6.25 GiB on standard-2, no swap |
| Capabilities | root with a reduced set (`CapEff 00000000abac35fb`), enough for isolate |
| cgroups | cgroup v2, writable. Root offers cpuset, cpu, io, memory, hugetlb, pids, misc |
| Namespaces | user, network, PID and mount namespaces all work |
| Container internet | Off. Outbound connections time out |

The entrypoint has to set up the cgroup tree itself, since there's no systemd: move every process into a child cgroup, enable `cpu cpuset memory pids` on the root and on `/sys/fs/cgroup/isolate`, and point isolate's `cg_root` there. isolate 2.7 also needs `first_uid`, `first_gid` and `num_boxes` in its config instead of `subid_user`.

## Limits (standard-2)

| Test | Result |
|---|---|
| Hello world, C and Python | Correct |
| 1 GB allocation under 256 MB | Killed, `cg-oom-killed:1`, so MLE is detectable |
| Fork bomb under 16 processes | Stopped after 15 children |
| 1 GB file write under 10 MB | Killed by SIGXFSZ |
| 1 GB stdout under 10 MB | Cut at 10 MB, killed by SIGXFSZ, so OLE is detectable |
| Network from inside the box | DNS fails, connect gives "Network is unreachable" |
| `sleep(60)` under 5 s wall | Killed at 5.1 s |
| Infinite loop under 2 s CPU | Killed at 2.09 s |
| Container after all tests | Still answering |

## Timing

A fixed C workload of about 1 second, CPU time as measured by isolate:

| Run | Median | Min | p95 | Max | Std dev |
|---|---|---|---|---|---|
| standard-2 (1 vCPU), 100 runs | 0.952 s | 0.899 s | 0.990 s | 1.066 s | 0.025 s |
| standard-1 (1/2 vCPU), 100 runs | 1.006 s | 0.919 s | 1.045 s | 1.057 s | 0.028 s |
| Fresh standard-2 #1, 30 runs | 0.973 s | 0.913 s | 1.050 s | | 0.041 s |
| Fresh standard-2 #2, 30 runs | 0.962 s | 0.876 s | 1.023 s | | 0.041 s |
| Fresh standard-2 #3, 30 runs | 0.982 s | 0.927 s | 1.049 s | | 0.030 s |

- Run to run, CPU time varies by about 3 to 4% (one standard deviation). The slowest run in each batch was 10 to 18% above the fastest.
- Fresh containers land within 3% of each other on median.
- On 1/2 vCPU, CPU time is just as steady but wall time doubles (median 1.92 s), because the container gets half a core.
- At 0.13 s, the same program varied by 17%. Very short runs are noisy in relative terms.

What this means for SwiftJudge:

- Judge by CPU time, never wall time. Wall limits are only a backstop, at 2 to 3 times the CPU limit.
- Set time limits at least 1.5 times the reference solution's CPU time. That's normal practice anyway and covers the ~18% worst case.
- A TLE within about 10% of the limit could be noise. Show judges how close it was, and consider one automatic rerun for those.
- Give each judge 1 full vCPU. Half a vCPU halves throughput and makes wall limits harder to set. PLAN.md section 4.1 picks the exact size.

## Cold starts

| Start | Time to agent answering |
|---|---|
| First start after deploy (image download) | 6.6 s |
| Later starts | 0.5 s, 3.5 s, 0.5 s |

Warming the pool at contest start covers this.

## Gotchas

- **Rosetta.** On Apple Silicon, the amd64 image can't run isolate locally: Rosetta doesn't support `clone3`. Build with `--build-arg PLATFORM=linux/arm64` for local tests. Cloudflare's real amd64 machines are fine.
- **Stopping right after a deploy or secret change** briefly failed (HTML 404 and error 1042) and worked a minute later. `run.mjs stop` now retries and checks.
- `wrangler containers list` showed a live instance after both reported stopped. Deleting the application cleared it. Count instances from our own state, not that list.

## Cost

About 15 minutes of container time in total, inside the Workers Paid allowance.
