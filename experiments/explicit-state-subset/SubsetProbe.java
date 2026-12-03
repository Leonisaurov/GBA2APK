package com.gba2apk.game;
import java.nio.file.*;
import java.util.concurrent.atomic.AtomicReference;
import java.util.Arrays;
public final class SubsetProbe {
    static void check(boolean b){if(!b)throw new AssertionError();}
    static void step(Game g,int keys){g.keys(keys);g.stepLogicFrame(200000);}
    static void same(Game a,Game b){
        check(a.frames()==b.frames()&&a.cycle==b.cycle&&a.blocks==b.blocks&&a.CPSR==b.CPSR&&
            Arrays.equals(a.R,b.R)&&Arrays.equals(a.timers,b.timers)&&Arrays.equals(a.timerTicks,b.timerTicks)&&
            Arrays.equals(a.io,b.io)&&Arrays.equals(a.keysTrace,b.keysTrace)&&Arrays.equals(a.ewram,b.ewram));
    }
    public static void main(String[] args)throws Exception{
        Path dir=Paths.get(args[0]);
        Game b=new Game(new byte[0]),a=new Game(new byte[0]);
        AtomicReference<Game> owner=new AtomicReference<>(a);
        GamePlayback lease=new GamePlayback(false);lease.foreground(true);
        SubsetState state=new SubsetState(dir,lease,owner);
        for(int k:new int[]{0,1,1,0}){step(a,k);step(b,k);}
        state.save(1);
        for(int k:new int[]{0,0,0})step(a,k);
        for(int k:new int[]{1,0,1})step(b,k);
        check(a.rw(0x02000000)!=b.rw(0x02000000));
        check(state.restore(1));
        Game resumed=owner.get();check(resumed!=a&&a.frames()==7);
        for(int k:new int[]{1,0,1})step(resumed,k);
        same(resumed,b);
        int before=resumed.rw(0x02000000);
        InstantSlots raw=new InstantSlots(dir,Program.ROM_SHA256,1);
        raw.save(2,new byte[]{0,0,0,0});
        try{state.restore(2);throw new AssertionError();}catch(InstantSlots.CorruptSlotException ok){}
        check(owner.get()==resumed&&resumed.rw(0x02000000)==before);
        byte[] payload=raw.load(1).payload();
        byte[] badPc=payload.clone();
        java.nio.ByteBuffer.wrap(badPc).putInt(8+66+66+8*4+15*4,0x03002000);
        raw.save(2,badPc);
        try{state.restore(2);throw new AssertionError();}catch(InstantSlots.CorruptSlotException ok){}
        byte[] badBuild=payload.clone();
        badBuild[8+66+2]=(byte)(badBuild[8+66+2]=='0'?'1':'0');
        raw.save(2,badBuild);
        try{state.restore(2);throw new AssertionError();}catch(InstantSlots.IncompatibleSlotException ok){}
        check(owner.get()==resumed&&resumed.rw(0x02000000)==before);
        resumed.ww(0x02000008,1);
        try{state.save(3);throw new AssertionError();}catch(InstantSlots.CorruptSlotException ok){}
        check(raw.load(3)==null);resumed.ww(0x02000008,0);
        byte[] original=resumed.save(),changed=original.clone();changed[0]=42;
        resumed.loadSave(changed);
        try{state.save(3);throw new AssertionError();}catch(InstantSlots.CorruptSlotException ok){}
        check(raw.load(3)==null);resumed.loadSave(original);
        check(lease.claimLink());
        try{state.restore(1);throw new AssertionError();}catch(IllegalStateException ok){}
        finally{lease.releaseLink();}
        resumed.attachMultiplayer(false,new MultiplayerSession.Mailbox(){
            public boolean isOpen(){return false;}
            public boolean offer(byte[] m){return false;}
            public byte[] poll(){return null;}
        });
        try{state.save(3);throw new AssertionError();}catch(IllegalStateException ok){}
        finally{resumed.detachMultiplayer();}
        check(owner.get()==resumed&&raw.load(3)==null);
        Game unsupported=new Game(new byte[0]);step(unsupported,0);owner.set(unsupported);
        unsupported.writeProvenRamCodeWord(0x03002000);
        try{state.save(3);throw new AssertionError();}catch(InstantSlots.CorruptSlotException ok){}
        unsupported=new Game(new byte[0]);unsupported.stepFrame(200000);owner.set(unsupported);
        try{state.save(3);throw new AssertionError();}catch(InstantSlots.CorruptSlotException ok){}
        check(raw.load(3)==null);
        System.out.println("PASS F4 scratch replacement, F7 deterministic Java CPU/timer/MMIO/EWRAM, old live branch untouched; corrupt/extra RAM/battery/Link/prepared code/visual history denied");
    }
}
