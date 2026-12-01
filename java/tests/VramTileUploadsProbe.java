package com.gba2apk.game;
import java.nio.file.Files;
import java.nio.file.Paths;
public final class VramTileUploadsProbe {
    public static void main(String[] a)throws Exception{
        byte[] rom=Program.NO_CARTRIDGE?new byte[0]:Files.readAllBytes(Paths.get(a[0]));
        int pc=Integer.parseInt(a[1]),vr=Integer.parseInt(a[2]),src=Integer.parseInt(a[3]),seed=Integer.parseInt(a[4]);
        Game g=new Game(rom);g.wh(vr-2,0x5591);g.wh(vr+128,0x6214);
        for(int i=0;i<2000&&g.R[15]!=pc;i++){
            int key=(g.R[15]&~1)|((g.CPSR&Game.CPSR_T)!=0?1:0);
            if(Program.run(g,key)==0)throw new AssertionError("missing block "+Integer.toHexString(key));
        }
        if(g.R[15]!=pc||g.rh(vr-2)!=0x5591||g.rh(vr+128)!=0x6214)throw new AssertionError("bad return or extent");
        for(int i=0;i<128;i++){
            int block=i>>>5; if(block>2)block=2;
            int want=(17*block+7*(i-32*block)+seed)&255;
            if(g.rb(vr+i)!=want)throw new AssertionError("ordered tile write "+i);
        }
        if(Program.NO_CARTRIDGE){
            try{g.rw(src);throw new AssertionError("unscoped source reuse");}
            catch(IllegalStateException ex){if(!ex.getMessage().contains("cartucho no traducida"))throw ex;}
        }
        System.out.printf("pc=%x r0=%x r1=%x cpsr=%x\n",g.R[15],g.R[0],g.R[1],g.CPSR);
    }
}
