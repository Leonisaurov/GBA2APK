/* White box test: compile only the hardened scanner against the pinned core. */
#include "ereader-hardened.c"
#include <assert.h>
#include <limits.h>
#include <stdio.h>

static void checkRaw(size_t n) {
    struct GBACartEReader scan={0};
    uint8_t raw[2912]={0};
    GBACartEReaderScan(&scan,raw,n);
    assert(scan.dots);
    const size_t dot=4*EREADER_DOTCODE_STRIDE+207+8;
    assert(scan.dots[dot]==0);
    /* Low nybble 2 has exactly one set bit, at index 3 of its five-dot symbol. */
    raw[0]=2;
    GBACartEReaderScan(&scan,raw,n);
    assert(scan.dots[dot]==1);
    assert(scan.dots[dot-1]==0);
    assert(scan.dots[dot+1]==0);
    assert(scan.dots[dot+35]==0);
    GBACartEReaderDeinit(&scan);
    assert(!scan.dots);
}

int main(void) {
    checkRaw(1872);
    checkRaw(2912);
    uint8_t row[EREADER_DOTCODE_STRIDE]={0};
    row[16]=1;
    row[EREADER_DOTCODE_STRIDE-1]=1;
    assert(_eReaderDotAt(row,0,0)==1);
    assert(_eReaderDotAt(row,-1,0)==0);
    assert(_eReaderDotAt(row,-1,1)==1);
    assert(_eReaderDotAt(row,3*(EREADER_DOTCODE_STRIDE-17),0)==1);
    assert(_eReaderDotAt(row,3*(EREADER_DOTCODE_STRIDE-16),0)==0);
    assert(_eReaderDotAt(row,INT_MAX,15)==0);
    puts("PASS both raw sizes render the expected dot transition; sampling clips at row edges");
}
