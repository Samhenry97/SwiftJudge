#!/bin/sh
# Sets up a cgroup v2 subtree for isolate (normally systemd's job), then starts the agent.
# Everything is logged to /var/log/setup.log, which /probe returns.
LOG=/var/log/setup.log
log() { echo "$*" >> "$LOG"; }
CG=/sys/fs/cgroup

log "cgroup mounts:"; grep cgroup /proc/mounts >> "$LOG" 2>&1
log "own cgroup: $(cat /proc/self/cgroup)"

if ! mkdir -p "$CG/isolate" 2>> "$LOG"; then
	log "cgroupfs not writable, trying a remount"
	mount -o remount,rw "$CG" 2>> "$LOG" || { umount "$CG" 2>> "$LOG"; mount -t cgroup2 cgroup2 "$CG" 2>> "$LOG"; }
	mkdir -p "$CG/isolate" 2>> "$LOG" || log "still can't create $CG/isolate"
fi
log "available controllers: $(cat $CG/cgroup.controllers 2>&1)"

# A cgroup can only hand controllers to its children if no processes live in it,
# so move everything into a sibling first.
mkdir -p "$CG/agent" 2>> "$LOG"
for p in $(cat "$CG/cgroup.procs" 2>/dev/null); do echo "$p" > "$CG/agent/cgroup.procs" 2>/dev/null; done

for c in cpu cpuset memory pids; do
	echo "+$c" > "$CG/cgroup.subtree_control" 2>> "$LOG" || log "root: +$c failed"
done
for c in cpu cpuset memory pids; do
	echo "+$c" > "$CG/isolate/cgroup.subtree_control" 2>> "$LOG" || log "isolate: +$c failed"
done
log "root subtree_control: $(cat $CG/cgroup.subtree_control 2>&1)"
log "isolate subtree_control: $(cat $CG/isolate/cgroup.subtree_control 2>&1)"

isolate --check-config >> "$LOG" 2>&1
log "isolate --check-config exit code: $?"

exec python3 /agent/agent.py
