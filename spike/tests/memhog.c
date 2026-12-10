// Allocates and touches 1 GB in 64 MB steps. Under a 256 MB limit it should be killed (MLE).
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
int main(void) {
	for (int i = 1; i <= 16; i++) {
		char *p = malloc(64 << 20);
		if (!p) { printf("malloc failed at %d MB\n", i * 64); return 2; }
		memset(p, i, 64 << 20);
		printf("%d MB\n", i * 64);
		fflush(stdout);
	}
	return 0;
}
