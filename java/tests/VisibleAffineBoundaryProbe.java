package com.gba2apk.game;

import java.lang.reflect.Field;
import java.lang.reflect.Method;

/** A renderer-state diagnostic, not a production audio/video timing gate. */
public final class VisibleAffineBoundaryProbe {
    private static final int LINE=1232,HBLANK=1006,BGX=0x04000028,SRC=0x03000200;
    private static final int INITIAL=0x0100,LOW=0x0200,HIGH=0x0001;
    private static Method advance;
    private static Field activeRaster;
    private static int sample,stride,cursor;
    private static void eq(int want,int got,String what){
        if(want!=got)throw new AssertionError(what+": expected "+Integer.toHexString(want)+", got "+Integer.toHexString(got));
    }
    private static Field field(String name)throws Exception{
        Field f=Game.class.getDeclaredField(name);f.setAccessible(true);return f;
    }
    private static final class Runtime {
        final Game game=new Game(new byte[0]);
        final int[] raster=new int[cursor+4];
        int now;
        Runtime()throws Exception{
            game.wh(0x04000000,0x0403); // BG2, affine Mode 3
            activeRaster.set(game,raster);
        }
        void through(int target)throws Exception{
            advance.invoke(game,target-now,raster);now=target;
        }
        int line(int y){return raster[y*stride+sample];}
        int programmedX(){return (game.io[0x28]&255)|((game.io[0x29]&255)<<8)|
            ((game.io[0x2a]&255)<<16)|((game.io[0x2b]&15)<<24);}
    }
    private static void splitWrite(int highAt,boolean beforeTie,boolean strict)throws Exception{
        Runtime game=new Runtime();
        AffineLineLatch model=new AffineLineLatch();
        game.game.wh(BGX,INITIAL);model.writeHalf(2,0,false,INITIAL);
        model.beginVisibleLine();
        game.through(HBLANK);
        eq(INITIAL,game.line(0),"current row completed before writes in blank");
        game.through(LINE-2);
        game.game.wh(BGX,LOW);model.writeHalf(2,0,false,LOW);
        final boolean reachesFirst=highAt<LINE||highAt==LINE&&beforeTie;
        if(reachesFirst){
            game.through(highAt);
            game.game.wh(BGX+2,HIGH);model.writeHalf(2,0,true,HIGH);
        }
        game.through(LINE);model.beginVisibleLine();
        final int modelLine=model.origin(2,0);
        eq(reachesFirst?0x10200:LOW,modelLine,"model before/after edge ordering");
        if(!reachesFirst){
            game.through(highAt);
            game.game.wh(BGX+2,HIGH);model.writeHalf(2,0,true,HIGH);
        }
        eq(modelLine,model.origin(2,0),"commits after capture do not mutate the sample");
        eq(0x10200,game.programmedX(),"programmed register ultimately has both halves");
        game.through(LINE+HBLANK);
        int live=game.line(1);
        System.out.printf("high half at %+d vs start (tie before=%s): model entry=0x%x Game sample=0x%x%n",
            highAt-LINE,beforeTie,modelLine,live);
        // Both exact-timestamp variants exercise explicit model queue order.
        // In live Game the host halfword is always written after advance()
        // has handled that timestamp; this API cannot insert a pre-edge tie.
        if(highAt!=LINE||!strict)
            eq(strict?modelLine:0x10200,live,"Game captured origin for scanline one");
        game.through(2*LINE+HBLANK);model.beginVisibleLine();
        eq(0x10200,model.origin(2,0),"late half belongs to following sample");
        eq(model.origin(2,0),game.line(2),"both policies converge one line later");
        eq(live,game.line(1),"past raster sample is immutable");
    }
    private static void scheduledBurst(int count,boolean strict)throws Exception{
        Runtime game=new Runtime();
        for(int i=0;i<count;i++)game.game.wh(SRC+i*2,i<<8);
        game.game.ww(0x040000b0,SRC);game.game.ww(0x040000b4,BGX);
        game.game.ww(0x040000b8,0xa0400000|count);
        game.through(HBLANK-1);eq(0,game.programmedX(),"DMA has not triggered");
        game.through(HBLANK);
        int atTrigger=game.programmedX()>>>8;
        game.through(HBLANK+4);
        int duringLead=game.programmedX()>>>8;
        game.through(HBLANK+9);
        int duringBeats=game.programmedX()>>>8;
        game.through(LINE);
        int atNextLine=game.programmedX()>>>8;
        game.through(LINE+HBLANK);
        int live=game.line(1)>>>8,model=AffineLineLatchProbe.observableOrigin(count);
        System.out.printf("DMA count=%d: HBlank=%d lead+4=%d beats+9=%d line start=%d raster origin=%d model=%d%n",
            count,atTrigger,duringLead,duringBeats,atNextLine,live,model);
        eq(strict?0:count-1,atTrigger,"Game trigger-time observation");
        eq(strict?0:count-1,duringLead,"Game activation and setup window");
        eq(strict?Math.min(count-1,2):count-1,duringBeats,"Game observation between early beats");
        eq(strict?model:count-1,atNextLine,"Game programmed origin at line boundary");
        eq(strict?model:count-1,live,"burst visible prefix");
    }
    public static void main(String[] args)throws Exception{
        boolean strict=args.length==1&&args[0].equals("--require-line-latch");
        if(args.length>0&&!strict)throw new IllegalArgumentException("expected --require-line-latch");
        advance=Game.class.getDeclaredMethod("advance",int.class,int[].class);advance.setAccessible(true);
        activeRaster=field("activeRaster");sample=field("AFFINE_SAMPLE").getInt(null);
        stride=field("RASTER_FIELDS").getInt(null);cursor=field("AFFINE_CURSOR").getInt(null);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("diagnostic must be detached");
        splitWrite(LINE-1,true,strict);splitWrite(LINE,true,strict);
        splitWrite(LINE,false,strict);splitWrite(LINE+1,false,strict);
        scheduledBurst(4,strict);scheduledBurst(240,strict);
        System.out.println(strict?"PASS live Game latching contract":"PASS reproduced and distinguished legacy HBlank samples");
    }
}
