package com.gba2apk.game;

final class CountedPairTemplateProbe {
    static void eq(int got,int want){if(got!=want)throw new AssertionError(Integer.toHexString(got)+" != "+Integer.toHexString(want));}
    public static void main(String[] args){
        int base=Integer.parseInt(args[0]),ret=Integer.parseInt(args[1]),
            first=Integer.parseInt(args[2]),second=(int)Long.parseLong(args[3]);
        Game g=new Game(new byte[0]);if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        g.R[0]=2;g.R[1]=base;g.R[2]=16;g.R[14]=ret|1;
        for(int i=0;i<24;i++)g.wb(base+i,(byte)0x99);
        g.stepFrame(700000);
        eq(g.R[15],ret+2);eq(g.R[7],0x77);
        eq(g.rw(base),first);eq(g.rw(base+4),second&0xff000000);
        eq(g.rw(base+8),first);eq(g.rw(base+12),second);
        eq(g.rw(base+16),0x99999999);eq(g.rw(base+20),0x99999999);
        System.out.println("PASS paired template, exact stride/count, all word lanes, return, JVM zero ROM");
    }
}
