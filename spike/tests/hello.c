// Reads two numbers and prints their sum. Checks that compile and run work at all.
#include <stdio.h>
int main(void) {
	long a, b;
	if (scanf("%ld %ld", &a, &b) != 2) return 1;
	printf("%ld\n", a + b);
	return 0;
}
