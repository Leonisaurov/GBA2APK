package com.gba2apk.game;

import java.lang.reflect.Field;
import java.lang.reflect.Method;

public final class PramLayerHistoryProbe {
    private static Field field(String name)throws Exception{
        Field f=Game.class.getDeclaredField(name);f.setAccessible(true);return f;
    }
    private static void require(boolean test,String what){if(!test)throw new AssertionError(what);}
    public static void main(String[] args)throws Exception{
        Game g=new Game(new byte[0]);
        int[] raster=new int[field("VISIBLE_COMPLETE").getInt(null)+1];
        Field history=field("historicalLayerPalettes");
        field("activeRaster").set(g,raster);
        Method advance=Game.class.getDeclaredMethod("advance",int.class,int[].class);
        advance.setAccessible(true);
        g.wh(0x05000002,0x11);
        advance.invoke(g,1232*2+1006,raster);
        g.wh(0x05000000,0x03c0);
        g.wh(0x05000002,0x11);
        require(history.get(g)==null,"no allocations for backdrop or identical writes");
        g.wh(0x05000002,0x22);
        byte[][] rows=(byte[][])history.get(g);
        require(rows!=null&&rows[0]==rows[1]&&rows[1]==rows[2]&&rows[3]==null,
            "first changed write shares one immutable copy across three rows");
        g.wh(0x05000202,0x33);
        require(rows[3]==null&&rows[0][2]==0x11&&rows[0][0x202]==0,
            "repeat writes during the same blank do not mutate saved rows");
        advance.invoke(g,1232,raster);
        g.wb(0x05000202,0x44);
        require(rows[3]!=null&&rows[3]!=rows[2]&&rows[3][2]==0x22&&rows[3][0x202]==0x33,
            "a new sampled band preserves post-write palette for following row");
        Game steady=new Game(new byte[0]);
        steady.wh(0x05000002,0x1234);
        steady.stepLogicFrame(700000);steady.stepFrame(700000);
        require(history.get(steady)==null,"no persistent history on logic-only/fixed-palette frames");
        System.out.println("PASS transient PRAM history: static, backdrop and repeated writes allocate no row copies");
    }
}
