package com.gba2apk.game;

public final class PaletteLargeFrameProbe {
    private static final int PALETTE=0x05000000;
    private static void refuses(Game g,int address,int destination,int base,int row,int bytes){
        try{
            NativePaletteBufferCopy.unrolledColor(g,address,destination,base,row,bytes);
            throw new AssertionError("Untranslated read was accepted");
        }catch(IllegalStateException ex){
            if(!ex.getMessage().contains("cartucho no traducida"))throw ex;
        }
    }
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("Needs detached mode");
        Game g=new Game(new byte[0]);
        int src=Integer.parseInt(args[0]),len=Integer.parseInt(args[1]);
        for(int row=0;row<len;row+=32)for(int offset=0;offset<32;offset+=2)
            if(NativePaletteBufferCopy.unrolledColor(g,src+row+offset,PALETTE,src,row,len)!=
                Integer.parseInt(args[2+(row+offset)/2]))
                throw new AssertionError("RGB15 color mismatch");
        refuses(g,src,PALETTE+0x200,src,0,len);
        refuses(g,src,PALETTE,src,0,len+32);
        refuses(g,src,PALETTE,src,0,len-32);
        refuses(g,src,PALETTE,src+2,0,len);
        refuses(g,src+1,PALETTE,src,0,len);
        refuses(g,src+32,PALETTE,src,0,len);
        refuses(g,src+32,PALETTE,src,2,len);
        refuses(g,src,PALETTE,src,-32,len);
        refuses(g,src+len,PALETTE,src,len,len);
        int ram=0x02000000;
        g.wh(ram,0x12c7);
        if(NativePaletteBufferCopy.unrolledColor(g,ram,PALETTE,ram,0,len)!=0x12c7)
            throw new AssertionError("Lost ordinary RAM fallback");
        System.out.println("PASS detached JVM palette: all RGB15 colors, live bounds, nine refusals and RAM fallback");
    }
}
