// Loops forever. The CPU-time limit should kill it (TLE).
int main(void) { volatile unsigned long x = 0; for (;;) x++; }
