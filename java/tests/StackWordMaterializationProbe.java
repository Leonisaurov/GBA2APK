package com.gba2apk.game;

import java.lang.reflect.Field;
import java.util.BitSet;

public final class StackWordMaterializationProbe {
    private static final int WORD=0x08001234;
    private static void eq(int want,int got,String label){
        if(want!=got)throw new AssertionError(label+": expected "+Integer.toHexString(want)+", got "+Integer.toHexString(got));
    }
    private static void pair(Game g,Field map,int at) throws Exception{
        boolean external=(at>>>24)==2;
        int rel=(at&(external?0x3ffff:0x7fff))+(external?0x8000:0);
        g.ww(at,WORD);g.R[13]=at-8;
        for(int byteIndex=-1;byteIndex<=4;byteIndex++){
            BitSet bits=new BitSet();bits.set(rel+byteIndex);map.set(g,bits);
            eq(byteIndex>=0&&byteIndex<=3?-1:WORD,g.copyStackWord(8),"unmaterialized RAM byte "+byteIndex);
        }
        map.set(g,null);
    }
    public static void main(String[] args) throws Exception {
        Game g=new Game(new byte[0]);
        Field missing=Game.class.getDeclaredField("missingIwram"), code=Game.class.getDeclaredField("virtualCrtCode");
        missing.setAccessible(true);code.setAccessible(true);
        pair(g,missing,0x02000120);pair(g,missing,0x03000120);pair(g,code,0x03000120);
        g.R[13]=0x02000120;BitSet onlyCode=new BitSet();onlyCode.set(0x120,0x124);code.set(g,onlyCode);
        eq(WORD,g.copyStackWord(0),"virtual IWRAM code has no effect on EWRAM");
        eq(-1,g.copyStackWord(1),"unaligned");
        g.R[13]=0x0203fffc;g.ww(g.R[13],WORD);
        eq(WORD,g.copyStackWord(0),"last whole EWRAM word");eq(-1,g.copyStackWord(4),"outside EWRAM");
        g.R[13]=0x03007ffc;g.ww(g.R[13],WORD);
        eq(WORD,g.copyStackWord(0),"last whole IWRAM word");eq(-1,g.copyStackWord(4),"outside IWRAM");
        g.R[13]=0x08000000;eq(-1,g.copyStackWord(0),"not work RAM");
        System.out.println("PASS stack proofs require all four bytes to be ordinary materialized WRAM");
    }
}
