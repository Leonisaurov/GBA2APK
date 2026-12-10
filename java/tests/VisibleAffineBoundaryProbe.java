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
    private static int rgb555(int pixel){
        return ((pixel>>>19)&31)|(((pixel>>>11)&31)<<5)|(((pixel>>>3)&31)<<10);
    }
    // Same final DMA register value in both runs, but different captured
    // line-one source X. Palette 0 and out-of-bounds both reveal OBJ,
    // whereas an in-bounds nonzero index can cover it even when RGB=0.
    private static void indexedTransparency(boolean strict)throws Exception{
        final int BLACK=0, BACK=0x03e0, OBJ=0x001f, BLUE=0x7c00;
        Runtime r=new Runtime();
        r.game.wh(0x04000000,0x1404); // BG2 and OBJ, Mode 4
        r.game.wh(0x04000020,0x100);r.game.wh(0x04000026,0); // fixed source row 0
        r.game.wh(0x05000000,BACK);r.game.wh(0x05000002,BLACK);
        r.game.wh(0x05000004,BLUE);r.game.wh(0x05000202,OBJ);
        for(int u=0;u<238;u+=2)r.game.wh(0x06000000+u,0x0202);
        r.game.wh(0x060000ee,0x0100); // transparent u=238, opaque black u=239
        for(int off=0;off<1024;off+=8)r.game.wh(0x07000000+off,0x0200);
        r.game.wh(0x07000000,0);r.game.wh(0x07000002,128);
        r.game.wh(0x07000004,512|(1<<10)); // valid bitmap OBJ tile; behind BG2
        for(int off=0;off<32;off+=2)r.game.wh(0x06014000+off,0x1111);
        for(int i=0;i<240;i++)r.game.wh(SRC+i*2,i<<8);
        r.game.ww(0x040000b0,SRC);r.game.ww(0x040000b4,BGX);
        r.game.ww(0x040000b8,0xa0400000|240);
        r.through(3*LINE+HBLANK);
        eq(239<<8,r.programmedX(),"indexed scene settled DMA register");
        Method render=Game.class.getDeclaredMethod("render",int[].class);render.setAccessible(true);
        eq((strict?110:239)<<8,r.line(1),"indexed scene actual line-one origin");
        render.invoke(r.game,(Object)r.raster);
        checkIndexedFrame(r.game.pixels(),strict?110:239,BLACK,BACK,OBJ,BLUE);
        if(!strict){
            // Exercise COMPOSITION with only the modeled prefix substituted.
            // This does NOT make Game's actual HBlank scheduling pass.
            int[] projected=r.raster.clone();
            projected[stride+sample]=AffineLineLatchProbe.observableOrigin(240)<<8;
            render.invoke(r.game,(Object)projected);
            checkIndexedFrame(r.game.pixels(),110,BLACK,BACK,OBJ,BLUE);
            eq(239<<8,r.line(1),"projected origin does not alter actual raster");
        }
        System.out.println("PASS indexed HBlank DMA composition: index-zero and overflow reveal OBJ, opaque RGB zero covers it");
    }
    private static void checkIndexedFrame(int[] output,int lineOneX,int black,int back,int obj,int blue){
        // Full lines guard against marker-only successes with faulty layering.
        for(int y=0;y<=2;y++){
            int origin=y==0?0:y==1?lineOneX:239;
            for(int x=0;x<240;x++){
                int u=x+origin,i=y*240+x;
                int under=(x>=128&&x<136)?obj:back;
                int expected=u<238?blue:u==239?black:under;
                eq(expected,rgb555(output[i]),"indexed DMA line "+y+" x="+x);
            }
        }
    }
    private static void slopeWriteAcrossBlank(int blankOffset)throws Exception{
        Runtime r=new Runtime();
        r.game.wh(0x04000022,0x100);  // PB before HBlank
        r.through(HBLANK+blankOffset);
        r.game.wh(0x04000022,0x300);  // new signed fractional advance for following rows
        r.through(2*LINE+HBLANK);
        eq(0,r.line(0),"PB write cannot retroactively change row zero origin");
        int expectedGameLine1=blankOffset<0?0x300:0x100;
        int expectedSourceModelLine1=0x300; // NBA advances at physical end of line
        eq(expectedGameLine1,r.line(1),"legacy PB line 1 offset");
        eq(expectedGameLine1+0x300,r.line(2),"legacy PB line 2 carry");
        System.out.printf("PB at HBlank%+d: Game next x=0x%x, NBA source policy x=0x%x%n",
            blankOffset,r.line(1),expectedSourceModelLine1);
    }
    private static void rasterBackdrop()throws Exception {
        final int palette=0x05000000, obj=0x001e;
        Runtime r=new Runtime();
        r.game.wh(0x04000000,0x1000); // OBJ only
        r.game.wh(0x04000050,0x2000); // backdrop is second target for semi-transparent OBJ
        r.game.wh(0x04000052,0x0808);
        r.game.wh(palette+0x202,obj);
        for(int i=0;i<1024;i+=8)r.game.wh(0x07000000+i,0x0200);
        for(int i=0;i<4;i++)r.game.wh(0x07000000+8*i,i%2==0?0:0x0400);
        for(int i=0;i<4;i++)r.game.wh(0x07000002+8*i,8+16*i);
        // x8..15 and x40..47: normal; x24..31 and x56..63: alpha.
        // Alternate a transparent OBJ index and an opaque one.
        for(int i=0;i<32;i+=2)r.game.wh(0x06010000+i,0x1010);
        final int[] rows={0x03c0,0,0x7800,0x0250};
        for(int y=0;y<rows.length;y++){
            r.game.wh(palette,rows[y]);
            r.through(y*LINE+HBLANK+32);
        }
        r.game.wh(palette,0x03de); // later write cannot repaint prior rows
        Method render=Game.class.getDeclaredMethod("render",int[].class);render.setAccessible(true);
        render.invoke(r.game,(Object)r.raster);
        int[] pixels=r.game.pixels();
        for(int y=0;y<rows.length;y++)for(int x=0;x<240;x++){
            boolean inObj=(8<=x&&x<64)&&((x-8)&15)<8&&(x&1)!=0;
            int c=rows[y];
            if(inObj&&((x-8)&16)==0)c=obj;
            // Component-wise average: clear each component's low bit before dividing.
            if(inObj&&((x-8)&16)!=0)c=((obj&0x7bde)>>1)+((rows[y]&0x7bde)>>1);
            eq(c,rgb555(pixels[y*240+x]),"backdrop sample/blend at "+x+","+y);
        }
        eq(0x03de,rgb555(pixels[7*240]),"unsampled-row fallback uses current palette");
        r.game.render();
        eq(0x03de,rgb555(r.game.pixels()[0]),"static renderer uses current palette");
        System.out.println("PASS HBlank PRAM[0] full rows, RGB zero, opaque/transparent OBJ and alpha against backdrop");
    }
    public static void main(String[] args)throws Exception{
        boolean backdrop=args.length==1&&args[0].equals("--require-backdrop");
        boolean strict=args.length==1&&args[0].equals("--require-line-latch");
        if(args.length>0&&!strict&&!backdrop)throw new IllegalArgumentException("expected --require-line-latch");
        advance=Game.class.getDeclaredMethod("advance",int.class,int[].class);advance.setAccessible(true);
        activeRaster=field("activeRaster");sample=field("AFFINE_SAMPLE").getInt(null);
        stride=field("RASTER_FIELDS").getInt(null);cursor=field("AFFINE_CURSOR").getInt(null);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("diagnostic must be detached");
        if(backdrop){rasterBackdrop();return;}
        splitWrite(LINE-1,true,strict);splitWrite(LINE,true,strict);
        splitWrite(LINE,false,strict);splitWrite(LINE+1,false,strict);
        if(!strict){slopeWriteAcrossBlank(-1);slopeWriteAcrossBlank(32);}
        scheduledBurst(4,strict);scheduledBurst(240,strict);indexedTransparency(strict);
        System.out.println(strict?"PASS live Game latching contract":"PASS reproduced and distinguished legacy HBlank samples");
    }
}
