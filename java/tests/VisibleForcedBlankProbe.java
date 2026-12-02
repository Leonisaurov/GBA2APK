package com.gba2apk.game;

import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.util.Arrays;

/** Direct PPU schedule controls complementing the translated ARM differential. */
public final class VisibleForcedBlankProbe {
    private static final int WHITE=0xffffffff, RED=0xffff0000;
    private static final int DISPLAY=0x04000000, PALETTE=0x05000000;
    private static int line, frame, rasterLength;
    private static Method advance, present;

    private static int option(String name)throws Exception{
        Field f=Game.class.getDeclaredField(name); f.setAccessible(true);return f.getInt(null);
    }
    private static Method method(String name,Class<?>... args)throws Exception{
        Method m=Game.class.getDeclaredMethod(name,args);m.setAccessible(true);return m;
    }
    private static Game display(boolean blank){
        Game g=new Game(new byte[0]);g.wh(PALETTE,0x1f);g.wh(DISPLAY,blank?0x80:0);return g;
    }
    private static void picture(Game g,int top,int bottom,int split,String test){
        int[] pixels=g.pixels();
        for(int i=0;i<pixels.length;i++)
            if(pixels[i]!=(i/Game.W<split?top:bottom))
                throw new AssertionError(test+" diverged at line "+i/Game.W);
    }
    private static void advance(Game g,int n,int[] raster)throws Exception{advance.invoke(g,n,raster);}
    private static void render(Game g,int[] raster)throws Exception{present.invoke(g,(Object)raster);}
    public static void main(String[] args)throws Exception{
        line=option("LINE");frame=option("FRAME");rasterLength=option("AFFINE_CURSOR")+4;
        advance=method("advance",int.class,int[].class);present=method("render",int[].class);

        Game set=display(false);int[] raster=new int[rasterLength];
        advance(set,line*80,raster);set.wh(DISPLAY,0x80);
        advance(set,frame-line*80,raster);render(set,raster);
        picture(set,RED,WHITE,80,"forced blank is applied only from its sampled line");
        set.render();picture(set,WHITE,WHITE,0,"a raster-free snapshot still sees current blank");

        Game vb=display(false);Arrays.fill(raster,0);
        advance(vb,line*160,raster);vb.wh(DISPLAY,0x80);
        advance(vb,frame-line*160,raster);render(vb,raster);
        picture(vb,RED,RED,0,"VBlank write does not recolor the preceding visible lines");
        Arrays.fill(raster,0);advance(vb,frame,raster);render(vb,raster);
        picture(vb,WHITE,WHITE,0,"unchanged forced blank stays white");

        Game steady=display(false);
        steady.wh(DISPLAY,0); // a repeat write must be equivalent to no transition
        Arrays.fill(raster,0);advance(steady,frame,raster);render(steady,raster);
        picture(steady,RED,RED,0,"unchanged active display stays red");
        Arrays.fill(raster,0);render(steady,raster);
        picture(steady,RED,RED,0,"unsampled raster uses current state");
        steady.wh(DISPLAY,0x80);render(steady,raster);
        picture(steady,WHITE,WHITE,0,"unsampled blank raster uses current state");
        System.out.println("PASS reverse transition, VBlank, steady and raster-free forced blank controls");
    }
}
