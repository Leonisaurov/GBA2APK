package com.gba2apk.game;

/**
 * Cycle-addressed, resumable DMA beats. No Game/CPU/PPU state is implicit.
 * The owner arbitrates PPU/timer/CPU deadlines against nextDeadline(), and
 * chooses whether same-cycle bus writes precede a device latch.
 * This is not itself a hardware clock or a WAITCNT decoder.
 */
final class TimedDma {
    static final long NEVER=Long.MAX_VALUE;
    static final int CHANNELS=4, ACTIVATE_CYCLES=2, ENTRY_CYCLES=1, EXIT_CYCLES=1;
    private static final int READ=1,WRITE=2,FINISH=3;

    interface Bus {
        int readCycles(int channel,int address,int width,boolean sequential);
        int writeCycles(int channel,int address,int width,boolean sequential);
        int read(int channel,int address,int width,long cycle);
        void write(int channel,int address,int width,int value,long cycle);
        void complete(int channel,int nextSource,int nextDestination,long cycle);
    }

    /** Addresses/count/modes already latched by the owning MMIO controller. */
    static final class Transfer {
        final int source,destination,width,count,sourceStep,destinationStep;
        final boolean reloadDestination;
        Transfer(int source,int destination,int width,int count,int sourceStep,int destinationStep,boolean reloadDestination){
            if(width!=2&&width!=4||count<1||count>65536||
                !allowedStep(sourceStep,width)||!allowedStep(destinationStep,width)||
                reloadDestination&&destinationStep!=width)throw new IllegalArgumentException("DMA transfer");
            this.source=source&~(width-1);this.destination=destination&~(width-1);this.width=width;this.count=count;
            this.sourceStep=sourceStep;this.destinationStep=destinationStep;this.reloadDestination=reloadDestination;
        }
        private static boolean allowedStep(int step,int width){return step==0||step==width||step==-width;}
    }

    private static final class Cursor {
        final Transfer spec;
        long readyAt;
        int source,destination,remaining;
        boolean started;
        Cursor(Transfer spec,long readyAt){
            this.spec=spec;this.readyAt=readyAt;source=spec.source;destination=spec.destination;remaining=spec.count;
        }
        Cursor(Cursor c){
            spec=c.spec;readyAt=c.readyAt;source=c.source;destination=c.destination;remaining=c.remaining;started=c.started;
        }
    }

    private final Cursor[] channels=new Cursor[CHANNELS];
    private long clock,busDeadline=NEVER;
    private int selected=-1,phase=0,data=0,previousBeat=-1;
    private boolean sequential;

    long now(){return clock;}
    boolean busBusy(){return selected>=0;}
    boolean queued(int id){return channels[check(id)]!=null;}

    /** True if a new activation was queued. An already-active trigger is not duplicated. */
    boolean request(int id,long triggerCycle,Transfer spec){
        check(id);
        if(triggerCycle<clock||spec==null)throw new IllegalArgumentException("DMA trigger");
        if(channels[id]!=null)return false;
        channels[id]=new Cursor(spec,plus(triggerCycle,ACTIVATE_CYCLES));
        return true;
    }

    boolean canCancelBeforeStart(int id){
        Cursor c=channels[check(id)];
        return c!=null&&!c.started;
    }

    /**
     * Cancels activation before it acquires the bus. Active hardware disable
     * behavior needs an explicit hardware policy in the owning controller.
     */
    boolean cancelBeforeStart(int id){
        if(!canCancelBeforeStart(id))return false;
        channels[id]=null;return true;
    }

    long nextDeadline(){
        long at=busDeadline;
        for(Cursor c:channels)if(c!=null&&c.readyAt>=0&&c.readyAt<at)at=c.readyAt;
        return at;
    }

    /** Process strictly before a same-cycle external event (for example a PPU latch). */
    void before(long target,Bus bus){run(target,false,bus);}
    /** Process before and including a same-cycle external event. */
    void through(long target,Bus bus){run(target,true,bus);}

    private void run(long target,boolean inclusive,Bus bus){
        if(target<clock||target==NEVER||bus==null)throw new IllegalArgumentException("DMA time");
        for(long at;(at=nextDeadline())!=NEVER&&(at<target||inclusive&&at==target);){
            clock=at;
            for(Cursor c:channels)if(c!=null&&c.readyAt==at)c.readyAt=-1;
            if(busDeadline==at)progress(bus);
            if(selected<0)pick(bus);
        }
        clock=target;
    }

    private void pick(Bus bus){
        for(int id=0;id<CHANNELS;id++){
            Cursor c=channels[id];
            if(c==null||c.readyAt>=0)continue;
            selected=id;phase=READ;sequential=previousBeat==id&&c.started;
            final int lead=c.started?0:ENTRY_CYCLES;
            c.started=true;
            busDeadline=plus(clock,lead+validCycles(bus.readCycles(id,c.source,c.spec.width,sequential)));
            return;
        }
        previousBeat=-1;
    }

    private void progress(Bus bus){
        final int id=selected;
        final Cursor c=channels[id];
        final Transfer spec=c.spec;
        switch(phase){
            case READ:
                data=bus.read(id,c.source,spec.width,clock);
                if(spec.width==2)data&=0xffff;
                phase=WRITE;
                busDeadline=plus(clock,validCycles(bus.writeCycles(id,c.destination,spec.width,sequential)));
                break;
            case WRITE:
                bus.write(id,c.destination,spec.width,data,clock);
                c.source+=spec.sourceStep;c.destination+=spec.destinationStep;
                previousBeat=id;
                if(--c.remaining==0){phase=FINISH;busDeadline=plus(clock,EXIT_CYCLES);}
                else{phase=0;busDeadline=NEVER;selected=-1;}
                break;
            case FINISH:
                channels[id]=null;phase=0;busDeadline=NEVER;selected=-1;
                bus.complete(id,c.source,spec.reloadDestination?spec.destination:c.destination,clock);
                break;
            default:throw new AssertionError("DMA phase");
        }
    }

    /** Independent copy, including an in-flight value captured before its destination write. */
    TimedDma copy(){
        TimedDma d=new TimedDma();
        for(int i=0;i<CHANNELS;i++)if(channels[i]!=null)d.channels[i]=new Cursor(channels[i]);
        d.clock=clock;d.busDeadline=busDeadline;d.selected=selected;d.phase=phase;d.data=data;
        d.previousBeat=previousBeat;d.sequential=sequential;
        return d;
    }

    private static int check(int id){if(id<0||id>=CHANNELS)throw new IllegalArgumentException("DMA channel");return id;}
    private static int validCycles(int cycles){
        if(cycles<1||cycles>1024)throw new IllegalArgumentException("DMA bus latency");
        return cycles;
    }
    private static long plus(long now,int cycles){
        if(now<0||now>=NEVER-cycles)throw new IllegalArgumentException("DMA deadline");
        return now+cycles;
    }
}
