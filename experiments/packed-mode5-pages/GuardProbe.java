package com.gba2apk.game;

final class GuardProbe {
    static void refuses(Runnable f, String message){
        try{f.run();throw new AssertionError("unexpected approval: "+message);}
        catch(IllegalStateException e){if(!e.getMessage().contains(message))throw e;}
    }
    static void eq(int actual,int expected){ if(actual!=expected)throw new AssertionError(
        Integer.toHexString(actual)+" != "+Integer.toHexString(expected)); }
    public static void main(String[] args){
        final Game g=new Game(new byte[0]);
        final int io=0x04000000;
        for(int page=0;page<2;page++){
            final int src=0x08001000+page*0xb000,dst=0x06000000+page*0xa000,
                mode=page==0?0x0415:0x0405,first=page==0?0x001e:0x83c0,last=page==0?0x7800:0xf800;
            g.wh(io,mode);
            eq(NativeVideo.header(g,src,dst,0),0);
            eq(NativeVideo.header(g,src,dst,2),10240);
            eq(NativeVideo.word(g,src+4,dst,0),first|first<<16);
            eq(NativeVideo.word(g,src+4,dst,40956),last|last<<16);
            refuses(()->NativeVideo.word(g,src+4,dst,40960),"Rango gráfico inválido");
            refuses(()->NativeVideo.header(g,src,dst+4,0),"cartucho no traducida");
            refuses(()->g.rh(src),"cartucho no traducida");
            for(int flip:new int[]{0x10,0x80,0x400,0x1,0x6}){
                g.wh(io,mode^flip);
                refuses(()->NativeVideo.header(g,src,dst,0),"cartucho no traducida");
            }
        }
        Game boots=new Game(new byte[0]);
        boots.wh(0x06014000,0x5aa5);boots.wh(0x06014002,0x35bd);
        for(int t=0;t<3;t++)boots.stepLogicFrame(700000);
        eq(boots.rh(0x06014000),0x5aa5);
        eq(boots.rh(0x06014002),0x35bd);
        eq(boots.rh(0x06000000),0x001e);
        eq(boots.rh(0x06009ffe),0x7800);
        eq(boots.rh(0x0600a000),0x83c0);
        eq(boots.rh(0x06013ffe),0xf800);
        System.out.println("PASS Mode 5 guards distinguish mode/page/blank, preserve raw bit 15, stop at OBJ");
    }
}
