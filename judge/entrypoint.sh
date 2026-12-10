#!/bin/sh
# Sets up the cgroup v2 tree isolate needs (normally systemd's job), a size-capped tmpfs for the
# boxes, then starts the judge agent. Findings from the spike are in spike/RESULTS.md.
LOG=/var/log/setup.log
log() { echo "$*" | tee -a "$LOG"; }
CG=/sys/fs/cgroup
# Everything in the sandboxes together stays under this, so the agent always has room.
SANDBOX_MB=${JUDGE_SANDBOX_MB:-2560}
BOXES_MB=${JUDGE_BOXES_MB:-1024}

if ! mkdir -p "$CG/isolate" 2>> "$LOG"; then
	log "cgroupfs not writable, trying a remount"
	mount -o remount,rw "$CG" 2>> "$LOG" || { umount "$CG" 2>> "$LOG"; mount -t cgroup2 cgroup2 "$CG" 2>> "$LOG"; }
	mkdir -p "$CG/isolate" 2>> "$LOG" || log "still can't create $CG/isolate"
fi

# A cgroup can only hand controllers to its children if no processes live in it, so move
# everything into a sibling first.
mkdir -p "$CG/agent" 2>> "$LOG"
for p in $(cat "$CG/cgroup.procs" 2>/dev/null); do echo "$p" > "$CG/agent/cgroup.procs" 2>/dev/null; done
for c in cpu cpuset memory pids; do
	echo "+$c" > "$CG/cgroup.subtree_control" 2>> "$LOG" || log "root: +$c failed"
	echo "+$c" > "$CG/isolate/cgroup.subtree_control" 2>> "$LOG" || log "isolate: +$c failed"
done
echo "${SANDBOX_MB}M" > "$CG/isolate/memory.max" 2>> "$LOG" || log "couldn't cap sandbox memory"
echo 0 > "$CG/isolate/memory.swap.max" 2>/dev/null

# Box files live in RAM, capped, so many small files can't fill the disk. Pages a program writes
# count against its own memory limit.
mount -t tmpfs -o "size=${BOXES_MB}m,mode=0700" tmpfs /var/local/lib/isolate 2>> "$LOG" \
	|| log "couldn't mount a tmpfs for boxes, using the disk"

isolate --check-config >> "$LOG" 2>&1 || log "isolate --check-config failed"

exec /usr/local/bin/judge-agent
