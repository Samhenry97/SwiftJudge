// Writes up to 1 GB to a file in 1 MB chunks. A file size limit should stop it (SIGXFSZ).
#include <stdio.h>
#include <string.h>
int main(void) {
	static char buf[1 << 20];
	memset(buf, 'x', sizeof buf);
	FILE *f = fopen("big.bin", "wb");
	if (!f) { perror("fopen"); return 2; }
	for (int i = 1; i <= 1024; i++) {
		if (fwrite(buf, 1, sizeof buf, f) != sizeof buf) { printf("write failed at %d MB\n", i); return 3; }
		fflush(f);
	}
	printf("wrote 1024 MB, no limit\n");
	return 0;
}
