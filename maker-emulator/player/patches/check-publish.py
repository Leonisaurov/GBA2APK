from pathlib import Path
from tempfile import TemporaryDirectory
from subprocess import run
source = Path('work/src/platform/android/android-main.c').read_text()
body = source[source.index('static bool _publishState('):source.index('static bool _stateAction(')]
with TemporaryDirectory() as path:
    folder = Path(path)
    trial = folder/'test.c'
    trial.write_text(r"""
#define _POSIX_C_SOURCE 200809L
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <stdbool.h>
#include <string.h>
#include <unistd.h>
#include <limits.h>
#include <fcntl.h>
#include <assert.h>
#include <dirent.h>
#include <sys/stat.h>
struct VFile {
    off_t (*seek)(struct VFile*, off_t, int);
    ssize_t (*size)(struct VFile*);
    ssize_t (*read)(struct VFile*, void*, size_t);
    const char *text;
    size_t amount, sent;
    bool fail;
};
""" + body + r"""
static off_t stateSeek(struct VFile *vf, off_t offset, int whence) {
    assert(offset == 0 && whence == SEEK_SET);
    vf->sent=0;
    return 0;
}
static ssize_t stateSize(struct VFile *vf) { return vf->amount; }
static ssize_t stateRead(struct VFile *vf, void *buf, size_t amount) {
    if (vf->fail && vf->sent) return -1;
    if (amount > 2) amount=2;
    memcpy(buf,vf->text+vf->sent,amount);
    vf->sent+=amount;
    return amount;
}
static void expect(const char *file,const char *text) {
    char actual[64]={0};
    FILE *in=fopen(file,"rb"); assert(in);
    assert(fread(actual,1,sizeof(actual),in)==strlen(text));
    assert(!strcmp(actual,text));
    assert(!fclose(in));
}
int main(void) {
    struct VFile state={.seek=stateSeek,.size=stateSize,.read=stateRead,.text="original1",.amount=9};
    assert(_publishState(&state,"quick"));
    expect("quick","original1");
    state.text="partial"; state.amount=7; state.fail=true;
    assert(!_publishState(&state,"quick"));
    expect("quick","original1");
    state.text="restored"; state.amount=8; state.fail=false;
    assert(_publishState(&state,"quick"));
    expect("quick","restored");
    state.text="automatic"; state.amount=9;
    assert(_publishState(&state,"auto"));
    expect("quick","restored");
    expect("auto","automatic");
    assert(!mkdir("refusal",0700));
    assert(!_publishState(&state,"refusal"));
    assert(!_publishState(&state,"missing/test"));
    state.amount=0;
    assert(!_publishState(&state,"auto"));
    expect("auto","automatic");
    DIR *files=opendir(".");
    assert(files);
    for (struct dirent *file; (file=readdir(files));) {
        assert(strncmp(file->d_name,"quick.",6));
        assert(strncmp(file->d_name,"auto.",5));
        assert(strncmp(file->d_name,"refusal.",8));
    }
    closedir(files);
    puts("PASS actual native state publisher: short reads, atomic replacement, separate files, partial serialization/rename/empty/restricted path refusals, temp cleanup");
}
""")
    run(["gcc","-std=c11","-Wall","-Wextra","-Werror",str(trial),"-o","test"],check=True,cwd=folder)
    run(["./test"],check=True,cwd=folder)
