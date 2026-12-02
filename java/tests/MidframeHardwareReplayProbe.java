package com.gba2apk.game;

import java.lang.reflect.Method;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.Arrays;

public final class MidframeHardwareReplayProbe {
    private static final int IO=0x04000000, VRAM=0x06000000, RAM=0x02000000;
    private static void need(boolean b,String why){if(!b)throw new AssertionError(why);}
    private static void advance(Game g,int cycles)throws Exception{
        Method m=Game.class.getDeclaredMethod("advance",int.class);
        m.setAccessible(true);m.invoke(g,cycles);
    }
    private static Game atMidline()throws Exception{
        Game g=new Game(new byte[0]);
        g.wh(IO,0x0403);g.wh(VRAM+2,0x03e0);g.ww(RAM+8,0x13570246);
        g.wh(IO+0x84,0x80);g.wh(IO+0x82,0x330c);
        g.ww(IO+0xa0,0x0a080604);g.ww(IO+0xa4,0x12100e0c);
        g.wh(IO+0x100,65536-1024);g.wh(IO+0x102,0x80);
        advance(g,Game.LINE*77+413);
        need(g.rh(IO+6)==77&&g.cycle%Game.LINE==413,"quiescent partial hardware phase");
        return g;
    }
    private static final class Result {
        final int[] pixels;final byte[] vram,memory;final short[] audio;final int cycle;
        Result(Game g){
            pixels=g.pixels();vram=g.vram.clone();memory=g.ewram.clone();cycle=g.cycle;
            short[] pcm=new short[2048];
            audio=Arrays.copyOf(pcm,g.drainAudio(pcm));
        }
        boolean same(Result that){
            return cycle==that.cycle&&Arrays.equals(pixels,that.pixels)&&Arrays.equals(vram,that.vram)&&
                Arrays.equals(memory,that.memory)&&Arrays.equals(audio,that.audio);
        }
    }
    private static Result replay(Game g,int keys){
        g.keys(keys);g.stepFrame(700000);
        need(g.rw(RAM)==(keys==0?0:31),"translated guest observes neutral/active key");
        need(g.rw(RAM+8)==0x13570246&&g.rh(VRAM+2)==0x03e0,"independent memory witnesses survive");
        return new Result(g);
    }
    private static void quiescentReplay(Path tmp)throws Exception{
        Game anchor=atMidline();
        Path raw=tmp.resolve("line77.state"),decoded=tmp.resolve("decoded.state");
        Headless.checkpoint(anchor,raw,true);
        InstantSlots slots=new InstantSlots(tmp,Program.ROM_SHA256,1);
        slots.save(1,Files.readAllBytes(raw));
        Files.write(decoded,slots.load(1).payload());
        Result neutral=replay(anchor,0),active=replay(atMidline(),1);
        need(neutral.audio.length>0,"nonempty PCM");
        boolean nonzero=false;for(short value:neutral.audio)if(value!=0)nonzero=true;
        need(nonzero,"checkpoint includes non-silent PCM");
        need(!Arrays.equals(neutral.pixels,active.pixels)&&!Arrays.equals(neutral.memory,active.memory),"active/control differ visibly and in RAM");
        Game cold=new Game(new byte[0]);Headless.checkpoint(cold,decoded,false);
        need(cold.rh(IO+6)==77&&cold.cycle%Game.LINE==413&&neutral.same(replay(cold,0)),"cold neutral equivalence");
        // Reuse a Game that already progressed with a different input.
        Headless.checkpoint(cold,decoded,false);
        need(active.same(replay(cold,1)),"rewind-like restore then active replay equivalence");
        Headless.checkpoint(cold,decoded,false);
        need(neutral.same(replay(cold,0)),"active future not leaked across a second restore");
        System.out.println("PASS partial hardware phase: queued PCM, memory, VRAM, pixels, neutral and active replay");
    }
    private static void activeRasterLimit(Path tmp)throws Exception{
        Game g=new Game(new byte[0]);g.wh(IO,0x0483); // force blank during first 80 scanlines
        Path unsupported=tmp.resolve("active-raster.state");
        boolean[] captured={false};
        g.blockObserver=pc->{
            int line=g.rh(IO+6);
            if(!captured[0]&&line==80){
                captured[0]=true;g.wh(IO,0x0403);
                try{Headless.checkpoint(g,unsupported,true);}
                catch(Exception e){throw new AssertionError(e);}
            }
        };
        g.stepFrame(700000);need(captured[0],"captured inside active visible field");
        Game cold=new Game(new byte[0]);Headless.checkpoint(cold,unsupported,false);
        cold.stepFrame(700000);
        int[] exact=g.pixels(),resumed=cold.pixels();
        need(exact[1]==0xffffffff&&resumed[1]==0xff000000,"observed loss of earlier sampled visible rows");
        need(exact[90*240+1]==resumed[90*240+1],"later undisturbed lines still agree");
        System.out.println("KNOWN LIMIT: an in-progress captured raster loses prior visible samples in diagnostic restore");
    }
    public static void main(String[] args)throws Exception{
        need(Program.NO_CARTRIDGE,"must be detached");
        Path tmp=Paths.get(args[0]);quiescentReplay(tmp);activeRasterLimit(tmp);
    }
}
