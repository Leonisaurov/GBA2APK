package com.gba2apk.game;
import java.nio.ByteBuffer;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.Arrays;
import java.util.concurrent.atomic.AtomicReference;
public final class SubsetProbe {
    private static void check(boolean x){if(!x)throw new AssertionError();}
    private static void step(Game g,int keys){g.keys(keys);g.stepFrame(200000);}
    private static short[] drain(Game g,int n){short[] samples=new short[n];return Arrays.copyOf(samples,g.drainAudio(samples));}
    private static void same(Game a,Game b){
        check(a.frames()==b.frames()&&a.cycle==b.cycle&&a.blocks==b.blocks&&a.CPSR==b.CPSR&&
            Arrays.equals(a.R,b.R)&&Arrays.equals(a.io,b.io)&&Arrays.equals(a.timers,b.timers)&&
            Arrays.equals(a.timerTicks,b.timerTicks)&&Arrays.equals(a.ewram,b.ewram)&&
            Arrays.equals(a.vram,b.vram)&&Arrays.equals(a.palette,b.palette)&&Arrays.equals(a.oam,b.oam)&&
            Arrays.equals(a.pixels(),b.pixels()));
    }
    public static void main(String[] args)throws Exception{
        Path dir=Paths.get(args[0]);
        Game old=new Game(new byte[0]),continuous=new Game(new byte[0]);
        AtomicReference<Game> owner=new AtomicReference<>(old);
        GamePlayback lease=new GamePlayback(false);lease.foreground(true);
        SubsetState codec=new SubsetState(dir,lease,owner);
        for(int frame=1;frame<=4;frame++){
            int input=frame&1;
            step(old,input);step(continuous,input);
            int drain=frame==4?101:8192;
            check(Arrays.equals(drain(old,drain),drain(continuous,drain)));
        }
        check(old.audioRate()==32768&&continuous.audioRate()==32768);
        codec.save(1);
        int[] f4=continuous.pixels();
        for(int input:new int[]{0,0,0})step(old,input);
        check(codec.restore(1));
        Game active=owner.get();
        check(active!=old&&old.frames()==7&&Arrays.equals(f4,active.pixels()));
        short[] pending=drain(continuous,8192);
        check(pending.length>400&&Arrays.equals(pending,drain(active,8192)));
        boolean nonzero=false;for(short x:pending)nonzero|=x!=0;check(nonzero);
        int later=0;
        for(int input:new int[]{1,0,1}){
            step(continuous,input);step(active,input);
            short[] wanted=drain(continuous,8192);
            check(wanted.length>=545&&wanted.length<=550&&Arrays.equals(wanted,drain(active,8192)));
            later+=wanted.length;same(active,continuous);
        }
        check(!Arrays.equals(old.pixels(),active.pixels()));
        // Valid outer checksum and valid visual state, but malformed PSG
        // identity/phase at the end of the same transaction must reject all of it.
        InstantSlots slots=new InstantSlots(dir,Program.ROM_SHA256,4);
        byte[] bad=slots.load(1).payload();
        int audio=8+66+66+8*4+16*4+64*4+1024+8+0x18000+1024+1024+240*160*4;
        ByteBuffer.wrap(bad).putInt(audio+3*4,8);
        slots.save(2,bad);
        try{codec.restore(2);throw new AssertionError("invalid audio restored valid picture");}
        catch(InstantSlots.CorruptSlotException expected){}
        check(owner.get()==active&&active.frames()==7);same(active,continuous);
        step(active,1);step(continuous,1);same(active,continuous);
        check(Arrays.equals(drain(active,8192),drain(continuous,8192)));
        System.out.println("PASS one A/V F4→F7 transaction, 38400 pixels, pending "+pending.length+
            " and fresh "+later+" PCM exact; altered PSG phase leaves both unchanged through F8");
    }
}
