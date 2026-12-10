// Sleeps for 60 seconds using no CPU. Only a wall-time limit catches it.
#include <unistd.h>
int main(void) { sleep(60); return 0; }
