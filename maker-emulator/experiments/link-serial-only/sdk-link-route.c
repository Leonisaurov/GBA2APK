/* SPDX-License-Identifier: CC0-1.0 */
/* Discardable SDK-only adb-shell route probe. No TLS/private data or listener. */
#include <arpa/inet.h>
#include <stdlib.h>
#include <sys/socket.h>
#include <unistd.h>

int main(int argc,char **argv) {
    if(argc!=2)return 64;
    char *end;
    long port=strtol(argv[1],&end,10);
    if(port<1 || port>65535 || *end)return 64;
    alarm(5);
    const struct sockaddr_in host={
        .sin_family=AF_INET,
        .sin_port=htons((unsigned short)port),
        .sin_addr.s_addr=htonl(0x0a000202U)
    };
    int fd=socket(AF_INET,SOCK_STREAM,0);
    if(fd<0)return 1;
    if(connect(fd,(const struct sockaddr*)&host,sizeof host)){close(fd);return 2;}
    char data[64];
    for(;;) {
        ssize_t n=read(fd,data,sizeof data);
        if(n<=0)break;
        if(write(STDOUT_FILENO,data,(size_t)n)!=n){close(fd);return 3;}
    }
    close(fd);
    return 0;
}
