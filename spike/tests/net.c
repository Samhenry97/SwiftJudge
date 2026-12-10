// Tries DNS and a raw TCP connection to 1.1.1.1:80. Both should fail.
#include <arpa/inet.h>
#include <errno.h>
#include <netdb.h>
#include <stdio.h>
#include <string.h>
#include <sys/socket.h>
#include <unistd.h>
int main(void) {
	struct addrinfo *res;
	int rc = getaddrinfo("cloudflare.com", "80", NULL, &res);
	printf("dns: %s\n", rc == 0 ? "RESOLVED (bad)" : gai_strerror(rc));

	int s = socket(AF_INET, SOCK_STREAM, 0);
	if (s < 0) { printf("socket: %s\n", strerror(errno)); return 0; }
	struct sockaddr_in a = { .sin_family = AF_INET, .sin_port = htons(80) };
	inet_pton(AF_INET, "1.1.1.1", &a.sin_addr);
	rc = connect(s, (struct sockaddr *)&a, sizeof a);
	printf("connect: %s\n", rc == 0 ? "CONNECTED (bad)" : strerror(errno));
	close(s);
	return 0;
}
