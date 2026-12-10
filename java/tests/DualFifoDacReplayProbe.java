package com.gba2apk.game;
import java.io.BufferedOutputStream;
import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;

public final class DualFifoDacReplayProbe {
    private static int pump(Game g, short[] b, OutputStream out, OutputStream tail)throws Exception{
        if(g.rh(0x06000000)!=8)throw new AssertionError("guest PC was not cartridge-mapped");
        if(g.audioRate()!=32768)throw new AssertionError("unstable mixer rate");
        int n=g.drainAudio(b);
        if(g.frames()>=8&&g.frames()<=12&&(n<548||n>549))
            throw new AssertionError("split DAC cadence frame "+g.frames()+": "+n);
        for(int i=0;i<n;i++){
            int v=b[i];
            out.write(v);out.write(v>>>8);
            if(tail!=null){tail.write(v);tail.write(v>>>8);}
        }
        return n;
    }
    private static void transitionQueue(int initialPeriod)throws Exception{
        final int io=0x04000000;
        Game g=new Game(new byte[0]);
        java.lang.reflect.Method advance=Game.class.getDeclaredMethod("advance",int.class);
        advance.setAccessible(true);
        g.wh(io+0x84,0x80);g.wh(io+0x82,0x330c);
        g.ww(io+0xa0,0x0a080604);g.ww(io+0xa4,0x12100e0c);
        g.wh(io+0x100,65536-initialPeriod);g.wh(io+0x102,0x80);
        advance.invoke(g,initialPeriod);
        if(g.audioRate()!=16777216/initialPeriod)throw new AssertionError("same-timer rate before switch");
        g.wh(io+0x82,0x730c);
        short[] b=new short[8];int n=g.drainAudio(b);
        if(n!=(initialPeriod==512?1:0)||(n==1&&b[0]!=2048))
            throw new AssertionError("queue transition must retain only same-rate samples");
        advance.invoke(g,511);
        if(g.drainAudio(b)!=0)throw new AssertionError("DAC sample too early");
        advance.invoke(g,1);
        if(g.audioRate()!=32768||g.drainAudio(b)!=1||b[0]!=
                (initialPeriod==512?2304:2048))throw new AssertionError("DAC sample on exact restored cadence");
    }

    public static void main(String[] args)throws Exception{
        if(!Program.NO_CARTRIDGE)throw new AssertionError("requires ROM-free translation");
        Game g=new Game(new byte[0]);
        Path dst=Paths.get(args[0]), checkpoint=Paths.get(args[1]);
        short[] b=new short[8192];int n=0;
        if(args.length==3){
            transitionQueue(512);transitionQueue(1024);
            try(OutputStream out=new BufferedOutputStream(Files.newOutputStream(dst));
                OutputStream tail=new BufferedOutputStream(Files.newOutputStream(Paths.get(args[2])))){
                for(int frame=1;frame<=18;frame++){
                    g.stepFrame(700000);
                    if(frame==8)Headless.checkpoint(g,checkpoint,true); // queue not drained yet
                    int current=pump(g,b,out,frame>=8?tail:null);
                    if(frame>=8)n+=current;
                }
            }
        }else{
            Headless.checkpoint(g,checkpoint,false);
            if(g.frames()!=8)throw new AssertionError("unexpected checkpoint profile");
            try(OutputStream out=new BufferedOutputStream(Files.newOutputStream(dst))){
                n+=pump(g,b,out,null); // queued samples at F8 also resumed exactly
                for(int frame=9;frame<=18;frame++){
                    g.stepFrame(700000);
                    n+=pump(g,b,out,null);
                }
            }
        }
        if(n<6000)throw new AssertionError("snapshot audio test too short");
        System.out.println("PASS checked rate, DAC cadence and post-checkpoint "+n+" samples");
    }
}
