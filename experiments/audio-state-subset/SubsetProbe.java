package com.gba2apk.game;
import java.nio.ByteBuffer;
import java.nio.file.*;
import java.util.concurrent.atomic.AtomicReference;
import java.util.Arrays;
public final class SubsetProbe {
    private static void check(boolean b){if(!b)throw new AssertionError();}
    private static void step(Game g){g.stepLogicFrame(200000);}
    private static short[] drain(Game g,int limit){
        short[] into=new short[limit];
        return Arrays.copyOf(into,g.drainAudio(into));
    }
    private static int mismatch(short[] a,short[] b){
        for(int i=0;i<Math.min(a.length,b.length);i++)if(a[i]!=b[i])return i;
        return a.length==b.length?-1:Math.min(a.length,b.length);
    }
    private static void same(Game a,Game b){
        check(a.frames()==b.frames()&&a.cycle==b.cycle&&a.blocks==b.blocks&&a.CPSR==b.CPSR&&
            Arrays.equals(a.R,b.R)&&Arrays.equals(a.io,b.io)&&Arrays.equals(a.ewram,b.ewram));
    }
    public static void main(String[] args)throws Exception{
        Path dir=Paths.get(args[0]);
        Game a=new Game(new byte[0]),b=new Game(new byte[0]);
        AtomicReference<Game> owner=new AtomicReference<>(a);
        GamePlayback lease=new GamePlayback(false);lease.foreground(true);
        SubsetState state=new SubsetState(dir,lease,owner);
        // Advance both independent original JVM executions to F4, while
        // observing and draining different host chunks within the same output.
        for(int f=1;f<=4;f++){
            step(a);step(b);
            int n=f==4?101:8192;
            check(mismatch(drain(a,n),drain(b,n))==-1);
        }
        check(a.audioRate()==32768&&b.audioRate()==32768);
        state.save(1);
        InstantSlots raw=new InstantSlots(dir,Program.ROM_SHA256,3);
        byte[] payload=raw.load(1).payload();
        step(a);step(a);step(a);drain(a,8192); // move live output/queue elsewhere
        check(state.restore(1));
        Game resumed=owner.get();
        check(resumed!=a&&a.frames()==7);
        same(resumed,b);
        short[] retained=drain(b,8192);
        check(retained.length>400&&mismatch(retained,drain(resumed,8192))==-1);
        check(Arrays.stream(toInts(retained)).anyMatch(x->x!=0));
        short[][] expected=new short[3][];
        int total=0;
        for(int i=0;i<3;i++){
            step(b);step(resumed);same(resumed,b);
            expected[i]=drain(b,8192);
            check(expected[i].length>=545&&expected[i].length<=550);
            total+=expected[i].length;
            check(mismatch(expected[i],drain(resumed,8192))==-1);
        }
        // Control 1: keep legal device counters, explicitly discard backlog.
        // An empty ring is legal in another host-drain history, but not equal.
        int audio=8+66+66+8*4+16*4+64*4+1024+8;
        byte[] noQueue=Arrays.copyOf(payload,audio+9*4);
        ByteBuffer.wrap(noQueue).putInt(audio+8*4,0);
        raw.save(2,noQueue);check(state.restore(2));
        int lost=mismatch(retained,drain(owner.get(),8192));check(lost==0);
        // Control 2: leave ring exact, change legitimate oscillator phase.
        byte[] phase=payload.clone();
        ByteBuffer ring=ByteBuffer.wrap(phase);
        ring.putInt(audio+3*4,(ring.getInt(audio+3*4)+4)&7);
        raw.save(3,phase);check(state.restore(3));
        Game moved=owner.get();check(mismatch(retained,drain(moved,8192))==-1);
        step(moved);int drift=mismatch(expected[0],drain(moved,8192));check(drift>=0);
        Path clockDir=Files.createDirectory(dir.resolve("other-cadence"));
        InstantSlots clockRaw=new InstantSlots(clockDir,Program.ROM_SHA256,3);
        SubsetState clockState=new SubsetState(clockDir,lease,owner);
        int cadence=-1;
        for(int clock:new int[]{0,511}){
            byte[] candidate=payload.clone();
            ByteBuffer.wrap(candidate).putInt(audio+5*4,clock);
            clockRaw.save(1,candidate);check(clockState.restore(1));
            Game shifted=owner.get();check(mismatch(retained,drain(shifted,8192))==-1);
            step(shifted);cadence=mismatch(expected[0],drain(shifted,8192));
            if(cadence>=0)break;
        }
        check(cadence>=0);owner.set(moved);
        // Syntactically correct outer envelope cannot authorize an impossible phase.
        ring.putInt(audio+3*4,8);raw.save(3,phase);raw.save(3,phase);
        try{state.restore(3);throw new AssertionError();}catch(InstantSlots.CorruptSlotException ok){}
        check(owner.get()==moved);
        // Pending Link and Direct Sound are outside the exact audio subset.
        check(lease.claimLink());
        try{state.save(1);throw new AssertionError();}catch(IllegalStateException expectedLink){}
        finally{lease.releaseLink();}
        moved.wh(0x04000082,0x0100);
        try{state.save(1);throw new AssertionError();}catch(InstantSlots.CorruptSlotException expectedSound){}
        System.out.println("PASS PSG F4 pending "+retained.length+" PCM; F5–F7 "+total+
            " PCM exact; no queue diverges at "+lost+", legal shifted oscillator diverges at F5 sample "+drift+", cadence sample "+cadence);
    }
    private static int[] toInts(short[] values){int[] out=new int[values.length];for(int i=0;i<out.length;i++)out[i]=values[i];return out;}
}
