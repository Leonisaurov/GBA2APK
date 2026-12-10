/* Two real libretro frontends through a private local socketpair or loopback TCP.
 * Intended for the designated CC0 fixture only, not a public network service.
 */
#define _POSIX_C_SOURCE 200809L
#include "libretro.h"
#include <errno.h>
#include <signal.h>
#include <stdarg.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <arpa/inet.h>
#include <netinet/tcp.h>
#include <sys/uio.h>
#include <sys/time.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>

#define MAX_PACKET 65536U
#define STEP_LIMIT 540U
#define MAX_ROM (1024U * 1024U)
static int role, wire, control;
static bool fail, ready, saw_active, summary_ok, rom_rejected, use_tcp, teardown, session_failed, reset_reconnect;
static unsigned char received[MAX_PACKET+4];
static size_t have, expected;
static pid_t relay_pid=-1;
static bool java_relay, disclosure;
static size_t packets_out, packets_in, frames;
static struct retro_netpacket_callback net;

static void delay(void) {
    const struct timespec ts = {0, 1700000};
    nanosleep(&ts, NULL);
}
static void mark_ready(const char* msg) {
    if (msg && strstr(msg, "GBA Wi-Fi Link ready: player ")) ready = true;
}
static void log_cb(enum retro_log_level level, const char* fmt, ...) {
    char text[1200];
    va_list args;
    va_start(args, fmt);
    vsnprintf(text, sizeof(text), fmt, args);
    va_end(args);
    mark_ready(text);
    if (strstr(text, "exact ROM mismatch")) rom_rejected = true;
    if (!teardown && strstr(text, "GBA Wi-Fi Link: failure schema=")) {
        // The quicker endpoint may already have entered the intentional
        // teardown barrier; its Y byte is visible without consuming it.
        char pending;
        if (recv(control,&pending,1,MSG_DONTWAIT|MSG_PEEK)!=1 || pending!='Y')
            session_failed=true;
    }
    char* stats = strstr(text, " status=");
    if (strstr(text, " fixture P") && stats) {
        unsigned a, b, t0, t1, e0, e1, d0, d1;
        if (sscanf(stats, " status=%x/%x transfers=%u/%u errors=%u/%u timeouts=%u/%u",
                &a, &b, &t0, &t1, &e0, &e1, &d0, &d1) == 8) {
            if (a == 3 && b == 3 && t0 >= 8 && t1 >= 8 && !e0 && !e1 && !d0 && !d1)
                summary_ok = true;
        }
        fprintf(stderr, "P%d %s", role, text);
    } else if (level >= RETRO_LOG_WARN || strstr(text, "GBA Wi-Fi Link")) {
        fprintf(stderr, "P%d %s", role, text);
    }
}
static bool env_cb(unsigned cmd, void* data) {
    switch (cmd) {
    case RETRO_ENVIRONMENT_SET_NETPACKET_INTERFACE:
        if (!data || net.start) return false;
        net = *(const struct retro_netpacket_callback*)data;
        return true;
    case RETRO_ENVIRONMENT_GET_LOG_INTERFACE:
        ((struct retro_log_callback*)data)->log = log_cb;
        return true;
    case RETRO_ENVIRONMENT_SET_MESSAGE:
        mark_ready(((struct retro_message*)data)->msg);
        return true;
    case RETRO_ENVIRONMENT_SET_MESSAGE_EXT:
        mark_ready(((struct retro_message_ext*)data)->msg);
        return true;
    case RETRO_ENVIRONMENT_GET_VARIABLE: {
        struct retro_variable* var = data;
        if (!strcmp(var->key, "mgba_link_netplay_latency")) {
            var->value = "stable";
            return true;
        }
        return false;
    }
    case RETRO_ENVIRONMENT_SET_PIXEL_FORMAT:
        return true;
    default:
        return false;
    }
}
static void send_cb(int flags, const void* data, size_t size, uint16_t dst) {
    if (!data && !size && (flags & RETRO_NETPACKET_FLUSH_HINT)) return;
    if (!data || !size || size > MAX_PACKET || (dst != (unsigned)(1-role) && dst != RETRO_NETPACKET_BROADCAST)) {
        fail = true;
        return;
    }
    /* Buffer is intentionally fixed by kernel. Overload fails the run rather
       than dropping reliable bytes, allocating indefinitely, or blocking. */
    ssize_t n;
    size_t wire_size=size;
    if (use_tcp) {
        uint32_t header=htonl((uint32_t)size);
        struct iovec chunks[]={{.iov_base=&header,.iov_len=4},{.iov_base=(void*)data,.iov_len=size}};
        struct msghdr message={.msg_iov=chunks,.msg_iovlen=2};
        n=sendmsg(wire,&message,MSG_DONTWAIT|MSG_NOSIGNAL);
        wire_size+=4;
    } else n=send(wire,data,size,MSG_DONTWAIT|MSG_NOSIGNAL);
    if (n < 0 || (size_t)n != wire_size) {
        fail = true;
        return;
    }
    ++packets_out;
}
static void recv_tcp(void) {
    for (unsigned i=0; i<64 && !fail; ++i) {
        size_t want=have<4?4:expected+4;
        ssize_t n=recv(wire,received+have,want-have,MSG_DONTWAIT);
        if (n<0 && (errno==EAGAIN || errno==EWOULDBLOCK)) break;
        if (n<0 && errno==EINTR) continue;
        if (n<=0) { fail=true; break; }
        have+=(size_t)n;
        if (have==4) {
            uint32_t header;
            memcpy(&header,received,4);
            expected=ntohl(header);
            if (!expected || expected>MAX_PACKET) { fail=true; break; }
        } else if (have>4 && have==expected+4) {
            ++packets_in;
            net.receive(received+4,expected,(uint16_t)(1-role));
            have=expected=0;
        }
    }
}
static void recv_cb(void) {
    if (use_tcp) { recv_tcp(); return; }
    unsigned char packet[MAX_PACKET];
    for (unsigned i=0; i<32 && !fail; ++i) {
        ssize_t n = recv(wire, packet, sizeof(packet), MSG_DONTWAIT | MSG_TRUNC);
        if (n < 0 && (errno == EAGAIN || errno == EWOULDBLOCK)) break;
        if (n < 0 && errno == EINTR) continue;
        if (n <= 0 || n > (ssize_t)sizeof(packet)) {
            fail = true;
            break;
        }
        ++packets_in;
        net.receive(packet, (size_t)n, (uint16_t)(1-role));
    }
}
static void video(const void* pixels, unsigned w, unsigned h, size_t pitch) {
    if (pixels && w == 240 && h == 160 && pitch >= 480) ++frames;
}
static size_t audio(const int16_t* data, size_t count) { (void)data; return count; }
static void poll_input(void) {}
static int16_t input(unsigned p, unsigned d, unsigned i, unsigned key) {
    (void)p; (void)d; (void)i;
    /* Each endpoint has distinct inputs. Fixture tests cable words itself. */
    return ready && (frames/20)%2 && key == (role ? RETRO_DEVICE_ID_JOYPAD_A : RETRO_DEVICE_ID_JOYPAD_B);
}
static void barrier(void) {
    char b = 'Y';
    if (send(control, &b, 1, MSG_NOSIGNAL) != 1 || recv(control, &b, 1, 0) != 1)
        fail = true;
}

static int endpoint(int which, int fd, int second, int ctl, const unsigned char* rom, size_t size, bool mismatch) {
    role = which; wire = fd; control = ctl;
    /* A global timeout bounds any deadlocked run or barrier. */
    alarm(18);
    retro_set_environment(env_cb);
    retro_set_video_refresh(video);
    retro_set_audio_sample_batch(audio);
    retro_set_input_poll(poll_input);
    retro_set_input_state(input);
    retro_init();
    struct retro_game_info game = { .path="probe.gba", .data=rom, .size=size };
    if (!retro_load_game(&game) || !net.start || !net.stop || !net.receive || !net.poll ||
            !net.connected || !net.disconnected || !net.protocol_version ||
            strcmp(net.protocol_version,"mgba-gba-link-replicated-v2"))
        return 2;
    unsigned char* save = retro_get_memory_data(RETRO_MEMORY_SAVE_RAM);
    if (!save || retro_get_memory_size(RETRO_MEMORY_SAVE_RAM) < 32) return 3;
    unsigned char own = (unsigned char)(role ? 0xC1 : 0xA0);
    save[23] = own;
    for (unsigned i=0; i<5; ++i) retro_run();
    if (disclosure) {
        size_t size=retro_get_memory_size(RETRO_MEMORY_SAVE_RAM);
        // Generated CC0 shim must actually force 32KiB SRAM.
        if (size!=32768 || save[0]!=0x53) {
            fprintf(stderr,"P%d synthetic cartridge did not activate SRAM: %zu\n",role,size);
            return 8;
        }
        for (size_t i=0;i<size;++i) save[i]=(unsigned char)(i*71 ^ (i>>8) ^ own);
        save[23]=own;
    }
    const unsigned rounds=second<0?1:2;
    for (unsigned round=0; round<rounds; ++round) {
        if (round) {
            close(wire);
            wire=second;
            if (reset_reconnect) {
                retro_reset();
                for (unsigned i=0;i<5;++i) retro_run();
            }
        }
        have=expected=0;
        ready=saw_active=summary_ok=rom_rejected=teardown=session_failed=false;
        packets_in=packets_out=0;
        size_t frame_before=frames;
        barrier();
        net.start((uint16_t)role, send_cb, recv_cb);
        if (!role && !net.connected(1)) return 4;
        for (unsigned i=0; i<(mismatch ? 70U : STEP_LIMIT) && !fail; ++i) {
            recv_cb();
            net.poll();
            retro_run();
            if (ready && retro_serialize_size() == 0) saw_active = true;
            delay();
        }
        teardown=true;
        barrier();
        if (!role) net.disconnected(1);
        net.stop();
        retro_run();
        bool persisted = save[23] == own;
        if (!persisted) fprintf(stderr,"P%d local save marker changed %02x\n",role,save[23]);
        fprintf(stderr,"P%d round=%u ready=%d active=%d cable=%d own-save=%d video=%zu sent=%zu received=%zu failed=%d\n",
                role,round+1,ready,saw_active,summary_ok,persisted,frames-frame_before,packets_out,packets_in,fail);
        bool ok=mismatch ? rom_rejected && !ready && !saw_active && persisted && packets_in && !fail :
            ready && saw_active && summary_ok && persisted && frames-frame_before>100 &&
            packets_out>100 && packets_in>100 && !fail && !session_failed;
        if (!ok) return 5;
        barrier();
    }
    retro_unload_game();
    retro_deinit();
    return 0;
}

static int tcp_pair(int out[2]) {
    int server=socket(AF_INET,SOCK_STREAM,0);
    if (server<0) return -1;
    struct sockaddr_in address={.sin_family=AF_INET,.sin_addr.s_addr=htonl(INADDR_LOOPBACK)};
    socklen_t size=sizeof(address);
    out[0]=out[1]=-1;
    int ok=0;
    if (bind(server,(const struct sockaddr*)&address,sizeof(address))==0 && listen(server,1)==0
            && getsockname(server,(struct sockaddr*)&address,&size)==0) {
        if (java_relay) {
            const char* java=getenv("MAKER_LINK_JAVA");
            const char* classes=getenv("MAKER_LINK_CLASSES");
            if (java && classes) {
                relay_pid=fork();
                if (relay_pid==0) {
                    close(server);
                    char port[6];
                    snprintf(port,sizeof(port),"%u",ntohs(address.sin_port));
                    execlp(java,java,"-cp",classes,"app.gbamaker.linkexperiment.LinkWireRelay",port,
                        disclosure?"--synthetic-disclosure":(char*)NULL,(char*)NULL);
                    _exit(68);
                }
                if (relay_pid>0) {
                    struct timeval timeout={5,0};
                    if (setsockopt(server,SOL_SOCKET,SO_RCVTIMEO,&timeout,sizeof(timeout))==0) {
                        out[0]=accept(server,NULL,NULL);
                        if (out[0]>=0) out[1]=accept(server,NULL,NULL);
                    }
                }
            }
        } else {
            out[0]=socket(AF_INET,SOCK_STREAM,0);
            if (out[0]>=0 && connect(out[0],(const struct sockaddr*)&address,size)==0)
                out[1]=accept(server,NULL,NULL);
        }
        int on=1;
        ok=out[1]>=0 && setsockopt(out[0],IPPROTO_TCP,TCP_NODELAY,&on,sizeof(on))==0
                     && setsockopt(out[1],IPPROTO_TCP,TCP_NODELAY,&on,sizeof(on))==0;
    }
    close(server);
    if (!ok) {
        for (unsigned i=0;i<2;++i) if (out[i]>=0) close(out[i]);
        if (relay_pid>0) { kill(relay_pid,SIGTERM); waitpid(relay_pid,NULL,0); }
    }
    return ok?0:-1;
}

int main(int argc, char** argv) {
    if (argc<2 || argc>5) return 64;
    bool mismatch=false,reconnect=false;
    for (int i=2;i<argc;++i) {
        if (!strcmp(argv[i],"--tcp") && !use_tcp) use_tcp=true;
        else if (!strcmp(argv[i],"--java-relay") && !use_tcp) java_relay=use_tcp=true;
        else if (!strcmp(argv[i],"--disclosure") && !disclosure) disclosure=true;
        else if (!strcmp(argv[i],"--different-rom") && !mismatch) mismatch=true;
        else if (!strcmp(argv[i],"--reconnect") && !reconnect) reconnect=true;
        else if (!strcmp(argv[i],"--reconnect-reset") && !reconnect) reconnect=reset_reconnect=true;
        else return 64;
    }
    if (reconnect && (!use_tcp || mismatch || java_relay)) return 64;
    if (disclosure && !java_relay) return 64;
    FILE* file = fopen(argv[1], "rb");
    if (!file) return 65;
    unsigned char* rom=malloc(MAX_ROM);
    if (!rom) return 66;
    size_t n = fread(rom, 1, MAX_ROM, file);
    if (ferror(file) || n < 192 || n >= MAX_ROM-1 || !feof(file)) return 65;
    fclose(file);
    int pair[2], gate[2], second[2]={-1,-1};
    if ((use_tcp ? tcp_pair(pair) : socketpair(AF_UNIX,SOCK_SEQPACKET,0,pair))
        || socketpair(AF_UNIX,SOCK_SEQPACKET,0,gate) || (reconnect && tcp_pair(second))) return 66;
    for (unsigned i=0; i<2; ++i) {
        int buf = 1024 * 1024;
        if (setsockopt(pair[i],SOL_SOCKET,SO_SNDBUF,&buf,sizeof(buf))
            || (reconnect && setsockopt(second[i],SOL_SOCKET,SO_SNDBUF,&buf,sizeof(buf)))) return 66;
    }
    pid_t children[2];
    for (int i=0; i<2; ++i) {
        children[i] = fork();
        if (children[i] < 0) return 67;
        if (!children[i]) {
            close(pair[1-i]); close(gate[1-i]); if (reconnect) close(second[1-i]);
            if (mismatch && i == 1) rom[n++] = 0;
            _exit(endpoint(i,pair[i],second[i],gate[i],rom,n,mismatch));
        }
    }
    close(pair[0]); close(pair[1]); close(gate[0]); close(gate[1]);
    if (reconnect) { close(second[0]); close(second[1]); }
    free(rom);
    bool ok = true;
    for (int i=0;i<2;++i) {
        int status;
        if (waitpid(children[i], &status, 0) < 0 || !WIFEXITED(status) || WEXITSTATUS(status)) ok=false;
    }
    if (relay_pid>0) {
        int status;
        if (waitpid(relay_pid,&status,0)<0 || !WIFEXITED(status) || WEXITSTATUS(status)) ok=false;
    }
    if (ok) printf("PASS %s: %s\n",java_relay?"Java framed stream relay":use_tcp?"framed localhost TCP":"Unix seqpacket",mismatch ?
        "exact ROM mismatch rejected before Link; both save markers preserved" :
        reconnect ? (reset_reconnect ? "two verified Multi-Pak rounds with an explicit game reset before retry; independent save backing" :
            "two verified Multi-Pak rounds on fresh TCP streams; independent save backing") :
        "cmd 78; real two-process Multi-Pak fixture; independent save backing; no Android/hardware claim");
    return !ok;
}
