package com.gba2apk.game;

final class GuardProbe {
    static void refuses(Runnable f, String message){
        try{f.run();throw new AssertionError("unexpected approval: "+message);}
        catch(IllegalStateException e){if(!e.getMessage().contains(message))throw e;}
    }
    static void eq(int actual,int expected){ if(actual!=expected)throw new AssertionError(actual+" != "+expected); }
    public static void main(String[] args){
        final Game g=new Game(new byte[0]);
        final int io=0x04000000;
        for(int page=0;page<2;page++){
            final int src=0x08001000+page*0xa000,dst=0x06000000+page*0xa000,
                mode=page==0?0x0414:0x0404;
            g.wh(io,mode);
            eq(NativeVideo.header(g,src,dst,0),0);
            eq(NativeVideo.header(g,src,dst,2),9600);
            eq(NativeVideo.word(g,src+4,dst,0),0x01010101*(page+1));
            eq(NativeVideo.word(g,src+4,dst,38396),0x03030303);
            refuses(()->NativeVideo.word(g,src+4,dst,38400),"Rango gráfico inválido");
            refuses(()->NativeVideo.header(g,src,dst+4,0),"cartucho no traducida");
            refuses(()->g.rh(src),"cartucho no traducida");
            for(int flip:new int[]{0x10,0x80,0x400,0x1}){
                g.wh(io,mode^flip);
                refuses(()->NativeVideo.header(g,src,dst,0),"cartucho no traducida");
            }
        }
        Game boots=new Game(new byte[0]);
        int[] gap={0x06009600,0x06009ffe,0x06013600,0x06013ffe,0x06014000};
        for(int addr:gap)boots.wh(addr,0x5aa5);
        for(int t=0;t<3;t++)boots.stepLogicFrame(700000);
        for(int addr:gap)eq(boots.rh(addr),0x5aa5);
        eq(boots.rh(0x06000000),0x0101);
        eq(boots.rh(0x0600a000),0x0202);
        System.out.println("PASS Mode 4 live display/page/blank mismatch, bounds and original page padding");
    }
}
