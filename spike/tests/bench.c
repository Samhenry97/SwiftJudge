// Fixed CPU-bound work for timing runs: a small integer hash loop plus array walks.
// Reads the number of rounds from stdin (60 rounds is about 0.13 s on Cloudflare's EPYC CPUs).
// Prints the result so the compiler can't skip the work.
#include <stdio.h>
#include <stdint.h>
#define N (1 << 20)
static uint32_t a[N];
int main(void) {
	int rounds = 60;
	if (scanf("%d", &rounds) != 1) rounds = 60;
	uint64_t h = 1469598103934665603ULL;
	for (uint32_t i = 0; i < N; i++) a[i] = i * 2654435761u;
	for (int round = 0; round < rounds; round++)
		for (uint32_t i = 0; i < N; i++) {
			h ^= a[(i * 7919u + round) & (N - 1)];
			h *= 1099511628211ULL;
		}
	printf("%llu\n", (unsigned long long)h);
	return 0;
}
