package com.gba2apk.game;

/** Experiment-only barrier, built around the real scheduler but not wired into Game. */
public final class HblankEpochProbe implements TimedDma.Bus {
    private static final int A=1,B=2,DST=0x03002000,SRC=0x08000180;
    private static final int WIDTH=4,COUNT=8,TAG=DST|1;
    private final TimedDma dma=new TimedDma();
    private int active=A,beats=0;
    private boolean armed,accepted;
    private long lastWrite=-1,finished=-1;
    private final boolean partial;
    HblankEpochProbe(){this(false);}
    HblankEpochProbe(boolean partial){this.partial=partial;}
    private static void check(boolean b){if(!b)throw new AssertionError();}
    private void arm(){armed=true;} // arm is not trigger, admission or install
    private void trigger(long cycle){
        check(armed);
        armed=false;accepted=true;
        check(dma.request(3,cycle,new TimedDma.Transfer(SRC,DST,WIDTH,COUNT,WIDTH,WIDTH,false)));
    }
    private int run(int key,int x){
        if(active==0||key!=TAG)throw new IllegalStateException("no runnable identity");
        return (x*5)^(active==A?42:85); // exact donor semantic oracle, never opcode reads
    }
    private void unavailable(int key){
        try{run(key,9);throw new AssertionError("dispatch admitted");}
        catch(IllegalStateException expected){}
    }
    private void otherWrite(int addr){
        if((addr>>>24)==3&&(addr&0x7fff)>=0x2000&&(addr&0x7fff)<0x2020){
            active=0;accepted=false;
        }
    }
    public int readCycles(int id,int addr,int width,boolean sequential){return 1;}
    public int writeCycles(int id,int addr,int width,boolean sequential){return 1;}
    // Detached typed transfer consumes a proved lane token, never a ROM opcode.
    public int read(int id,int addr,int width,long cycle){
        return id==3&&width==WIDTH&&addr==SRC+WIDTH*beats?beats+1:0;
    }
    public void write(int id,int addr,int size,int value,long cycle){
        active=0;
        final boolean fail=partial&&beats==1;
        accepted &= !fail&&id==3&&addr==DST+WIDTH*beats&&size==WIDTH&&value==beats+1;
        beats++;
        lastWrite=cycle;
    }
    public void complete(int id,int src,int dst,long cycle){
        finished=cycle;
        if(accepted&&id==3&&beats==COUNT&&src==SRC+WIDTH*COUNT&&dst==DST+WIDTH*COUNT)
            active=B;
        accepted=false;
    }
    public static void main(String[] args){
        HblankEpochProbe ok=new HblankEpochProbe();
        ok.arm();ok.dma.through(100,ok);check(ok.run(TAG,7)==9&&ok.beats==0);
        ok.trigger(100);
        ok.dma.through(104,ok);check(ok.run(TAG,7)==9&&ok.beats==0);
        ok.dma.through(105,ok);check(ok.beats==1);ok.unavailable(TAG);
        ok.dma.through(119,ok);check(ok.beats==8&&ok.lastWrite==119&&ok.finished==-1);
        ok.unavailable(TAG); // even last beat is not completion/writeback.
        ok.dma.through(120,ok);check(ok.finished==120&&ok.run(TAG,9)==120);ok.unavailable(DST);
        HblankEpochProbe broken=new HblankEpochProbe(true);
        broken.arm();broken.trigger(100);broken.dma.through(120,broken);
        check(broken.beats==8&&broken.finished==120);broken.unavailable(TAG);
        HblankEpochProbe rewrite=new HblankEpochProbe();
        rewrite.arm();rewrite.trigger(100);rewrite.dma.through(105,rewrite);
        rewrite.otherWrite(0x0300a000); // competing writer via physical alias
        rewrite.dma.through(120,rewrite);rewrite.unavailable(TAG);
        HblankEpochProbe canceled=new HblankEpochProbe();
        canceled.arm();canceled.trigger(100);check(canceled.dma.cancelBeforeStart(3));
        canceled.dma.through(120,canceled);check(canceled.beats==0&&canceled.run(TAG,7)==9);
        System.out.println("PASS arm+trigger gap keeps A; writes 105…119 invalidate; only completion 120 publishes B; bad lane/alias/cancel/wrong ISA controls");
    }
}
