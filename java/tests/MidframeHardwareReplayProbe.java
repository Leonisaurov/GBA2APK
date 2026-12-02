package com.gba2apk.game;

import java.lang.reflect.Method;
import java.io.IOException;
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
    private static void guardedRaster(Path tmp)throws Exception{
        Game prior=atMidline();
        Path state=tmp.resolve("guarded-raster.state");
        Headless.checkpointOutsideRaster(prior,state,true);
        byte[] payload=Files.readAllBytes(state);
        InstantSlots slots=new InstantSlots(tmp,Program.ROM_SHA256,1);
        slots.save(3,payload);
        Game candidate=new Game(new byte[0]),reference=new Game(new byte[0]);
        candidate.wh(IO,0x0483);reference.wh(IO,0x0483);
        reference.blockObserver=pc->{if(reference.rh(IO+6)==80)reference.wh(IO,0x0403);};
        boolean[] witnessed={false};
        candidate.blockObserver=pc->{
            if(witnessed[0]||candidate.rh(IO+6)!=80)return;
            witnessed[0]=true;
            candidate.wh(IO,0x0403);
            int clock=candidate.cycle,pcBefore=candidate.pc();
            for(boolean capture:new boolean[]{true,false}){
                try{
                    Headless.checkpointOutsideRaster(candidate,state,capture);
                    if(capture)slots.save(3,Files.readAllBytes(state));
                    throw new AssertionError("active raster operation accepted");
                }catch(IOException e){
                    need(e.getMessage().contains("raster activo"),"guard must take precedence over file work");
                }catch(Exception e){throw new AssertionError(e);}
                need(candidate.cycle==clock&&candidate.pc()==pcBefore&&candidate.rh(IO)==0x0403,
                    "rejection before mutating game state");
            }
        };
        reference.stepFrame(700000);candidate.stepFrame(700000);
        need(witnessed[0]&&Arrays.equals(candidate.pixels(),reference.pixels())&&
            candidate.pixels()[1]==0xffffffff&&candidate.pixels()[90*240+1]==0xff000000,
            "guard leaves historical/updated raster output exactly unchanged");
        need(Arrays.equals(payload,Files.readAllBytes(state))&&Arrays.equals(payload,slots.load(3).payload())&&
            !slots.load(3).recovered,"guard leaves prior committed checkpoint and slot intact");
        Headless.checkpointOutsideRaster(candidate,state,false);
        need(candidate.rh(IO+6)==77&&candidate.cycle==prior.cycle,"offline restore still accepted");
        System.out.println("PASS active raster capture/restore rejected before Game, file, or slot mutation");
    }
    private static final int DST=VRAM+0x100,SRC=RAM+0x100,
        DMA3=IO+0xd4, CTRL=IO+0xde, IF=IO+0x202, IRQS=(1<<11)|(1<<4);
    private static void hardwareEdge(Game g)throws Exception{
        advance(g,7);
        need(g.rh(IO+6)==159&&g.rw(DST)==0&&(g.rh(IF)&IRQS)==0,"one cycle before DMA and cascaded IRQ");
        advance(g,1);
        need(g.rh(IO+6)==160&&g.rw(DST)==0x12345678&&(g.rh(IF)&IRQS)==IRQS,
            "VBlank transfers DMA and Timer0 overflow cascades Timer1 on same cycle");
        need((g.rh(CTRL)&0x8000)==0,"one-shot DMA is disabled");
        g.wh(IF,IRQS);g.ww(SRC,0x89abcdef);
        advance(g,7);
        need(g.rw(DST)==0x12345678&&(g.rh(IF)&IRQS)==0,"acknowledgment and no DMA replay");
        advance(g,1);
        need(g.rw(DST)==0x12345678&&(g.rh(IF)&IRQS)==(1<<4),
            "next timer period interrupts, but DMA cannot transfer again");
    }
    private static void hardwareEdgeReplay(Path dir,boolean capture)throws Exception{
        Path state=dir.resolve("pending-dma-timer.state");
        InstantSlots slots=new InstantSlots(dir,Program.ROM_SHA256,1);
        Game g=new Game(new byte[0]);
        if(capture){
            advance(g,Game.LINE*160-8);
            g.ww(SRC,0x12345678);g.ww(DMA3,SRC);g.ww(DMA3+4,DST);
            g.wh(DMA3+8,1);g.wh(CTRL,0xd400);
            g.wh(IO+0x104,0xffff);g.wh(IO+0x106,0xc4);
            g.wh(IO+0x100,0xfff8);g.wh(IO+0x102,0x80);
            Headless.checkpoint(g,state,true);slots.save(2,Files.readAllBytes(state));Files.delete(state);
            hardwareEdge(g);
        }else{
            Files.write(state,slots.load(2).payload());
            Headless.checkpoint(g,state,false);hardwareEdge(g);
            Headless.checkpoint(g,state,false);hardwareEdge(g);
            System.out.println("PASS one-shot VBlank DMA and cascaded Timer1 IRQ: continuous, new JVM, warm replay");
        }
    }
    public static void main(String[] args)throws Exception{
        need(Program.NO_CARTRIDGE,"must be detached");
        Path tmp=Paths.get(args[0]);
        if(args.length>1){hardwareEdgeReplay(tmp,args[1].equals("capture"));return;}
        quiescentReplay(tmp);activeRasterLimit(tmp);guardedRaster(tmp);
    }
}
