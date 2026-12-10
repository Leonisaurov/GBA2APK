package com.gba2apk.game;
public final class FrameSkinProbe {
    public static void main(String[] args){
        int table=Integer.parseInt(args[0]),store=Integer.parseInt(args[1]),n=Integer.parseInt(args[2]),save=0x02007000;
        for(int i=0;i<n;i++){
            Game g=new Game(new byte[0]);
            int tiles=Integer.parseInt(args[3+2*i]),pat=Integer.parseInt(args[4+2*i]);
            g.ww(store,save);g.wb(save+20,i*8);
            g.stepLogicFrame(700000);
            if(g.R[7]!=0x7b||NativeFrameSkin.field0(g,table+8*i,false)!=tiles||
                NativeFrameSkin.field0(g,table+8*i,true)!=pat||g.rw(store+4)!=pat)throw new AssertionError("skin fields");
            try{NativeFrameSkin.field0(g,table+8*n,true);throw new AssertionError("invalid skin row");}
            catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        }
        Game g=new Game(new byte[0]);int regs=0x040000d4,vram=0x06005900,source=Integer.parseInt(args[3]),id=n-4;
        g.ww(regs,source);g.ww(regs+4,vram);
        g.wh(vram-2,0x1c19);g.wh(vram+288,0x1073);
        if(NativeFrameSkin.dma(g,regs,0x80000091)||!NativeFrameSkin.dma(g,regs,0x80000090))
            throw new AssertionError("frame DMA bounds");
        for(int j=0;j<288;j++)if(g.rb(vram+j)!=((j*37+j*j+id)&255))
            throw new AssertionError("pixel-index packing at "+j);
        if(g.rh(vram-2)!=0x1c19||g.rh(vram+288)!=0x1073||(g.rh(regs+10)&0x8000)!=0)
            throw new AssertionError("DMA writes or control beyond the proven region");
        int extra=Integer.parseInt(args[3+2*n]),bytes=Integer.parseInt(args[4+2*n]);
        g.ww(regs,extra);g.ww(regs+4,vram+320);
        if(!NativeFrameSkin.dma(g,regs,0x80000000|(bytes/2)))throw new AssertionError("4bpp strip queue");
        for(int j=0;j<bytes;j++)if(g.rb(vram+320+j)!=((j*11+j*j*2+25)&255))
            throw new AssertionError("raw tile stripe");
        System.out.println("PASS detached window skin selection and geometry guards");
    }
}
