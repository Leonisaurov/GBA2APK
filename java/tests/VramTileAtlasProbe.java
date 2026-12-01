package com.gba2apk.game;
import java.nio.file.Files;
import java.nio.file.Paths;
public final class VramTileAtlasProbe {
    public static void main(String[] a)throws Exception{
        byte[] rom=Program.NO_CARTRIDGE?new byte[0]:Files.readAllBytes(Paths.get(a[0]));
        int pc=Integer.parseInt(a[1]),blank=Integer.parseInt(a[2]),src=Integer.parseInt(a[3]),
            tiles=Integer.parseInt(a[4]),seed=Integer.parseInt(a[5]),dst=blank+32;
        Game g=new Game(rom);g.wh(blank-2,0xa319);g.wh(dst+tiles*32,0x1389);
        for(int i=0;i<32;i+=2)g.wh(blank+i,0xabcd);
        for(int i=0;i<4000&&g.R[15]!=pc;i++){
            int key=(g.R[15]&~1)|((g.CPSR&Game.CPSR_T)!=0?1:0);
            if(Program.run(g,key)==0)throw new AssertionError("missing block "+Integer.toHexString(key));
        }
        if(g.R[15]!=pc||g.rh(blank-2)!=0xa319||g.rh(dst+tiles*32)!=0x1389||
            g.R[0]!=dst+tiles*32||g.R[1]!=src+tiles*32)throw new AssertionError("atlas extent/writeback");
        for(int i=0;i<32;i++)if(g.rb(blank+i)!=0)throw new AssertionError("zero tile was skipped");
        for(int i=0;i<tiles*32;i++)if(g.rb(dst+i)!=((((i*29)^(i>>>5))*7+seed)&255))throw new AssertionError("bad atlas byte "+i);
        if(Program.NO_CARTRIDGE){
            try{g.rw(src);throw new AssertionError("unscoped atlas");}
            catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        }
        System.out.printf("pc=%x dst=%x src=%x flags=%x\n",g.R[15],g.R[0],g.R[1],g.CPSR);
    }
}
