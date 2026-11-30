package com.gba2apk.game;

public final class CartFetchProbe {
    private static void expect(int want,int address,int width,boolean seq,int wait){
        int got=Game.unbufferedCartCycles(address,width,seq,wait);
        if(want!=got)throw new AssertionError(String.format("%x: %d vs %d",address,got,want));
    }
    public static void main(String[] args){
        expect(8,0x08000100,4,false,0);
        expect(6,0x08000100,4,true,0);
        expect(8,0x08020000,4,true,0);
        expect(5,0x0a020000,2,true,0);
        expect(9,0x0c000100,2,true,0);
        expect(18,0x0d000100,4,true,0);
        expect(4,0x08000100,4,true,0x14);
        expect(2,0x0b000100,2,true,0x80);
        expect(2,0x0d000100,2,true,0x400);
        Game g=new Game(new byte[0]);g.stepFrame(700000);
        if(g.rw(0x02000004)!=0x51)throw new AssertionError("fixture no llegó a la lectura");
        int timer=g.rw(0x02000000);
        g.wh(0x04000204,0xffff);
        if(g.rh(0x04000204)!=0x5fff)throw new AssertionError("máscara WAITCNT");
        System.out.println(timer);
    }
}
