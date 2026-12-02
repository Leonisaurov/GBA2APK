package com.gba2apk.game;

import java.lang.reflect.Method;

final class FifoCascadeRateProbe {
    private static void check(Method advance,boolean cascade,boolean fifoB,int divider,int reload0,int rate,int count)
        throws Exception {
        Game g=new Game(new byte[0]);
        g.wh(0x04000100,reload0);
        g.wh(0x04000102,0x80|divider);
        g.wh(0x04000104,cascade?0xfffe:0xfc00);
        // TM1's lowest bits must not divide an already cascaded clock.
        g.wh(0x04000106,cascade?0x87:0x80);
        g.wh(0x04000082,fifoB?0x7008:0x0704);
        g.ww(fifoB?0x040000a4:0x040000a0,0x7f017faa);
        advance.invoke(g,65536);
        int samples=g.drainAudio(new short[256]);
        if(g.audioRate()!=rate||samples!=count)
            throw new AssertionError("fifoB="+fifoB+" cascade="+cascade+
                " rate="+g.audioRate()+" samples="+samples+" expected="+rate+"/"+count);
    }
    public static void main(String[] args)throws Exception{
        if(!Program.NO_CARTRIDGE)throw new AssertionError("unexpected cart");
        Method advance=Game.class.getDeclaredMethod("advance",int.class);
        advance.setAccessible(true);
        for(boolean fifoB:new boolean[]{false,true}){
            check(advance,false,fifoB,0,0xfe00,16384,64);
            check(advance,true,fifoB,0,0xfe00,16384,64);
            check(advance,true,fifoB,1,0xfffc,32768,128);
        }
    }
}
