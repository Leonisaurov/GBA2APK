#include "direct.h"
#include <assert.h>
#include <dirent.h>
#include <signal.h>
#include <stdbool.h>
#include <stdio.h>
#include <string.h>
#include <sys/resource.h>
#include <sys/stat.h>
#include <unistd.h>

#define RED 0xffff0000U
#define GREEN 0xff00ff00U
#define BLUE 0xff0000ffU
static uint32_t image[DIRECT_PIXELS];
static struct Direct *start(const char *path) {
    const char *error=NULL;
    struct Direct *d=direct_open(path,&error);
    if (!d) fprintf(stderr,"open %s: %s\n",path,error);
    assert(d && error==NULL);
    return d;
}
static void frame(struct Direct *d,uint32_t keys,uint32_t expected) {
    for(int i=0;i<7;i++) direct_frame(d,keys,image);
    for(int i=0;i<DIRECT_PIXELS;i++) assert(image[i]==expected);
}
static void copy(const char *src,const char *dst,bool different) {
    FILE *in=fopen(src,"rb"),*out=fopen(dst,"wb");
    assert(in && out);
    int c;
    while((c=getc(in))!=EOF) assert(putc(c,out)!=EOF);
    if(different) assert(fwrite("VERS",1,4,out)==4);
    assert(!fclose(in)); assert(!fclose(out));
}
int main(void) {
    struct Direct *d=start("test.gba");
    assert(direct_save(NULL,1)==DIRECT_STATE_INVALID);
    assert(direct_load(d,6)==DIRECT_STATE_INVALID);
    assert(direct_load(d,-2)==DIRECT_STATE_INVALID);
    assert(direct_load(d,DIRECT_SAVE_QUICK)==DIRECT_STATE_MISSING);
    frame(d,0,RED);
    assert(direct_save(d,DIRECT_SAVE_AUTO)==DIRECT_STATE_OK);
    assert(direct_save(d,1)==DIRECT_STATE_OK);
    frame(d,1,BLUE);
    assert(direct_save(d,DIRECT_SAVE_QUICK)==DIRECT_STATE_OK);
    assert(direct_save(d,5)==DIRECT_STATE_OK);
    assert(direct_load(d,DIRECT_SAVE_AUTO)==DIRECT_STATE_OK);
    frame(d,0,RED);
    // Force a genuine partial filesystem write while replacing quick.
    struct rlimit old, limited;
    assert(!getrlimit(RLIMIT_FSIZE,&old));
    limited=old; limited.rlim_cur=100;
    assert(signal(SIGXFSZ,SIG_IGN)!=SIG_ERR);
    assert(!setrlimit(RLIMIT_FSIZE,&limited));
    assert(direct_save(d,DIRECT_SAVE_QUICK)==DIRECT_STATE_IO);
    assert(!setrlimit(RLIMIT_FSIZE,&old));
    assert(direct_load(d,DIRECT_SAVE_QUICK)==DIRECT_STATE_OK);
    frame(d,0,BLUE);
    // A destination directory forces rename to fail after the complete write.
    assert(!mkdir("test.gba.slot2.state",0700));
    assert(direct_save(d,2)==DIRECT_STATE_IO);
    assert(direct_load(d,2)==DIRECT_STATE_IO);
    assert(!rmdir("test.gba.slot2.state"));
    assert(direct_load(d,2)==DIRECT_STATE_MISSING);
    assert(direct_load(d,1)==DIRECT_STATE_OK);
    frame(d,0,RED);
    assert(direct_load(d,5)==DIRECT_STATE_OK);
    frame(d,0,BLUE);
    direct_close(d);

    d=start("test.gba");
    frame(d,0,GREEN);  // A persisted battery save despite loading old RED states.
    assert(direct_load(d,1)==DIRECT_STATE_OK);
    frame(d,0,RED);
    assert(direct_load(d,DIRECT_SAVE_QUICK)==DIRECT_STATE_OK);
    frame(d,0,BLUE);
    FILE *spoof=fopen("test.gba.slot1.state","r+b");
    assert(spoof && !fseek(spoof,-1,SEEK_END));
    int last=getc(spoof);
    assert(last>=0 && !fseek(spoof,-1,SEEK_END) && putc(last^1,spoof)>=0 && !fclose(spoof));
    assert(direct_load(d,1)==DIRECT_STATE_INCOMPATIBLE);
    frame(d,0,BLUE);
    direct_close(d);

    copy("test.gba","revision.gba",true);
    copy("test.gba.quick.state","revision.gba.quick.state",false);
    d=start("revision.gba");
    assert(direct_load(d,DIRECT_SAVE_QUICK)==DIRECT_STATE_INCOMPATIBLE);
    frame(d,0,RED);
    direct_close(d);
    DIR *dir=opendir("."); assert(dir);
    for (struct dirent *f;(f=readdir(dir));) assert(!strstr(f->d_name,".state."));
    closedir(dir);
    puts("PASS native mGBA state restoration + persistent battery; quick/auto/slots distinct; partial writes, rename, checksum, revision and absent-state refusals");
}
