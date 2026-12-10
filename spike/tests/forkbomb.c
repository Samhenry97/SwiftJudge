// Forks until it can't. With a process limit, fork fails early and it reports how many it got.
#include <stdio.h>
#include <stdlib.h>
#include <unistd.h>
int main(void) {
	int n = 0;
	for (;;) {
		pid_t pid = fork();
		if (pid < 0) { printf("fork failed after %d children\n", n); return 3; }
		if (pid == 0) { pause(); _exit(0); }
		if (++n >= 100000) { printf("made %d children, no limit\n", n); return 4; }
	}
}
