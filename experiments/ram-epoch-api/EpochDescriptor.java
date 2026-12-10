package com.gba2apk.game;

/** Immutable inert data. Only exact generated registry objects are authorized. */
final class EpochDescriptor {
    final int id, pc, source, dest, control, end, base, srcReg, dstReg, ctlReg, key;
    final String imageHash, installerHash;
    EpochDescriptor(int id,int pc,int source,int dest,int control,int end,int base,
            int srcReg,int dstReg,int ctlReg,int key,String imageHash,String installerHash){
        int width=(control>>>16)==0x8400?4:(control>>>16)==0x8000?2:0;
        int bytes=(control&65535)*width;
        if(id<1||id>2||(pc&3)!=0||(source&3)!=0||source<0x08000000||
            (dest&3)!=0||dest<0x03000000||bytes<=0||bytes>256||dest>0x03007e00-bytes||
            end<=0||end>bytes||(key&~1)!=dest||((end&((key&1)==0?3:1))!=0)||
            base<0||base>=13||srcReg<0||srcReg>=dstReg||dstReg>=ctlReg||ctlReg>=13||
            base==srcReg||base==dstReg||base==ctlReg||
            !imageHash.matches("[0-9a-f]{64}")||!installerHash.matches("[0-9a-f]{64}"))
            throw new IllegalArgumentException("invalid executable image descriptor");
        this.id=id;this.pc=pc;this.source=source;this.dest=dest;this.control=control;this.end=end;
        this.base=base;this.srcReg=srcReg;this.dstReg=dstReg;this.ctlReg=ctlReg;this.key=key;
        this.imageHash=imageHash;this.installerHash=installerHash;
    }
    boolean overlaps(int start,int n){
        int first=dest&0x7fff, bytes=(control&65535)*((control>>>16)==0x8400?4:2);
        return n>0&&start<first+bytes&&first<(long)start+n;
    }
    boolean matches(int s,int d,int mode,int count,int unit){
        return s==source&&d==dest&&mode==control>>>16&&count==(control&65535)&&
            unit==((mode==0x8400)?4:2);
    }
}
