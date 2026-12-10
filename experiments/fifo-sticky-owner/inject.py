from pathlib import Path
import sys
source, output=map(Path,sys.argv[1:])
s=source.read_text()
def once(old, new):
    global s
    assert s.count(old)==1,old
    s=s.replace(old,new)
old="    private void fillAudioDma(int ch){"
once(old,'''    private transient ExperimentalFifoOwners experimentalFifoOwners;
    private static final class ExperimentalFifoOwners {
        final int[] owner=new int[2], binding={-1,-1,-1};
    }
    void enableExperimentalFifoOwnership(){
        if(experimentalFifoOwners!=null||cycle!=0||serial!=0||blocks!=0||
                (raw16(io,0xc6)&0x8000)!=0||(raw16(io,0xd2)&0x8000)!=0)
            throw new IllegalStateException("experimental FIFO ownership requires cold start");
        experimentalFifoOwners=new ExperimentalFifoOwners();
    }
    // Fail closed before register write for control transitions not in scope.
    private void checkExperimentalFifoWrite(int off,int val,int old){
        ExperimentalFifoOwners e=experimentalFifoOwners;
        val&=0xffff;
        if(e==null||val==old)return;
        for(int i=1;i<=2;i++){
            int cnt=0xba+12*i, prior=e.binding[i];
            boolean enabled=(raw16(io,cnt)&0x8000)!=0;
            if(prior>=0&&enabled&&(off==cnt-6||off==cnt-4))
                unsupported("experimental FIFO: live destination write");
            if(off!=cnt||(val&0x8000)==0)continue;
            if(enabled){
                if(prior>=0)unsupported("experimental FIFO: live control edit");
                continue;
            }
            if((val&0x3000)!=0x3000){
                if(prior>=0)unsupported("experimental FIFO: mode replacement");
                continue;
            }
            int dst=(raw16(io,cnt-6)|(raw16(io,cnt-4)<<16))&0x07ffffff;
            int ch=dst==0x040000a0?0:dst==0x040000a4?1:-1;
            if(ch<0||(val!=0xb640&&val!=0xf640)||(prior>=0&&prior!=ch))
                unsupported("experimental FIFO: unproved DMA binding");
        }
    }
'''+old)
once('''    private void fillAudioDma(int ch){
        for(int i=1;i<=2;i++){''','''    private void fillAudioDma(int ch){
        for(int i=1;i<=2;i++){
            if(experimentalFifoOwners!=null&&experimentalFifoOwners.owner[ch]!=i)continue;''')
once('''        int old=raw16(io,off);
        if(timedRamDma!=null&&off>=0xba''','''        int old=raw16(io,off);
        if(experimentalFifoOwners!=null)checkExperimentalFifoWrite(off,val,old);
        if(timedRamDma!=null&&off>=0xba''')
once('''                val=(val&~0x60)|0x0440;
                put16(io,off,val);''','''                val=(val&~0x60)|0x0440;
                put16(io,off,val);
                if(experimentalFifoOwners!=null){
                    int ch=(dmaDst[i]-0x040000a0)>>>2;
                    experimentalFifoOwners.binding[i]=ch;
                    experimentalFifoOwners.owner[ch]=i;
                }''')
# Keep resets not previously proved out of the scoped prototype.
once('''    private void resetGeneralRegisters(){
        //''','''    private void resetGeneralRegisters(){
        if(experimentalFifoOwners!=null)unsupported("experimental FIFO: BIOS reset outside scope");
        //''')
output.write_text(s)
