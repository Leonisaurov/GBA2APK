package com.gba2apk.game;
import java.nio.file.*;
public final class RetainedInlineAsciiProbe {
    static Game fixture(byte[] rom,int pc,int obj,int src,int size){
        Game g=new Game(rom);g.CPSR|=Game.CPSR_T;g.R[15]=pc;
        g.R[4]=0;g.R[5]=obj;g.R[6]=src;g.R[7]=obj+36;g.R[8]=src+8;g.R[9]=32;
        g.ww(obj-4,((size+3)&~3)+8);return g;
    }
    public static void main(String[] a)throws Exception{
        byte[] rom=Program.NO_CARTRIDGE?new byte[0]:Files.readAllBytes(Paths.get(a[0]));
        int pc=Integer.parseInt(a[1]),stop=Integer.parseInt(a[2]),src=Integer.parseInt(a[3]),
            size=Integer.parseInt(a[4]),off=Integer.parseInt(a[5]),obj=0x02008008;
        Game g=fixture(rom,pc,obj,src,size);g.ww(obj+size,0x28191559);
        for(int i=0;i<20&&g.R[15]!=stop;i++)if(Program.run(g,g.R[15]|1)==0)throw new AssertionError("missing block");
        if(g.R[15]!=stop||g.R[6]!=src+8||g.R[8]!=src+8||g.R[3]!=obj+off+8||
            g.rb(obj+off+8)!=0||g.rw(obj+size)!=0x28191559)throw new AssertionError("bad writeback or heap guard");
        for(int i=0;i<8;i++)if(g.rb(obj+off+i)!=a[6].charAt(i))throw new AssertionError("bad retained text");
        if(Program.NO_CARTRIDGE){
            Game bad=fixture(rom,pc,obj,src,size);bad.R[8]++;bad.ww(obj+off,0x28191559);
            try{Program.run(bad,pc|1);throw new AssertionError("wrong high-tail alias allowed");}
            catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
            if(bad.rw(obj+off)!=0x28191559)throw new AssertionError("marker field partially written");
        }
        System.out.printf("pc=%x r6=%x r8=%x dst=%x flags=%x\n",g.R[15],g.R[6],g.R[8],g.R[3],g.CPSR);
    }
}
