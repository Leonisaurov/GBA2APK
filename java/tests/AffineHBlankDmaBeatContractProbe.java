package com.gba2apk.game;

/** Executable candidate contract against the DMA scheduler, not a GBA clock oracle. */
public final class AffineHBlankDmaBeatContractProbe implements TimedDma.Bus {
    private static final int SRC=0x03000200, BG2X=0x04000028, HBLANK=1006, NEXT=2238;
    private static final int HIGH=0x0f800000;
    private int raw=HIGH,writes=0;
    private int nextSource=SRC, completions=0;
    private boolean enabled=true, irq=false, repeat;

    private static void eq(long expected,long actual,String label){
        if(expected!=actual)throw new AssertionError(label+": expected "+expected+", got "+actual);
    }
    private static void yes(boolean actual,String label){if(!actual)throw new AssertionError(label);}
    public int readCycles(int ch,int addr,int width,boolean sequential){return 1;}
    public int writeCycles(int ch,int addr,int width,boolean sequential){return 1;}
    public int read(int ch,int addr,int width,long time){
        eq(0,ch,"DMA0");eq(2,width,"16-bit source");
        eq(SRC+2*writes,addr,"live source progresses exactly once per write");
        return 0x100*(1+((addr-SRC)>>>1));
    }
    public void write(int ch,int addr,int width,int value,long time){
        eq(BG2X,addr,"fixed low halfword only");eq(2,width,"16-bit MMIO");
        raw=(raw&0xffff0000)|(value&0xffff);writes++;
    }
    public void complete(int ch,int source,int destination,long time){
        eq(BG2X,destination,"destination remains fixed");
        nextSource=source;completions++;enabled=repeat;irq=true;
    }
    private boolean trigger(TimedDma core,long when,int count){
        if(!enabled)return false;
        return core.request(0,when,new TimedDma.Transfer(nextSource,BG2X,2,count,2,0,false));
    }
    private int signed(){return raw<<4>>4;}
    private static void run(int count){
        TimedDma core=new TimedDma();
        AffineHBlankDmaBeatContractProbe bus=new AffineHBlankDmaBeatContractProbe();
        bus.repeat=count==4;
        yes(bus.trigger(core,HBLANK,count),"arm first trigger");
        eq(0,bus.writes,"trigger itself commits no writes");
        int first=HBLANK+5,last=first+2*(count-1);
        for(int i=0;i<count;i++){
            int tick=first+2*i;
            core.before(tick,bus);eq(i,bus.writes,"sampler before the tied beat");
            core.through(tick,bus);eq(i+1,bus.writes,"sampler after tied beat");
            eq((HIGH+i*0x100+0x100)<<4>>4,bus.signed(),"keep high half and signed reference");
            yes(!bus.irq&&bus.enabled,"completion must not fire at the write");
        }
        yes(!bus.trigger(core,last,count),"pending finish cannot admit duplicate trigger");
        core.through(last+1,bus);eq(1,bus.completions,"one completion event");
        yes(bus.irq&&bus.enabled==bus.repeat,"IRQ and enable policy at completion");
        bus.irq=false;
        yes(bus.trigger(core,NEXT,count)==bus.repeat,"repeat policy across HBlanks");
        core.before(NEXT+5,bus);eq(count,bus.writes,"no next write before its beat");
        core.through(NEXT+5,bus);eq(count+(bus.repeat?1:0),bus.writes,"next line observes next source");
        core.through(NEXT+5+2*(count-1)+1,bus);
        eq(count*(bus.repeat?2:1),bus.writes,"no dropped or duplicated writes");
        eq(bus.repeat?2:1,bus.completions,"completion per admitted window");
    }
    public static void main(String[] args){
        run(1);run(4);
        System.out.println("PASS candidate BG2X beat contract: widths, tied order, repeating source, and completion IRQ");
    }
}
