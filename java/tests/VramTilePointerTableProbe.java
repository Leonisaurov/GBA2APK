package com.gba2apk.game;
import java.nio.file.Files;
import java.nio.file.Paths;
public final class VramTilePointerTableProbe {
    public static void main(String[] a)throws Exception{
        byte[] rom=Program.NO_CARTRIDGE?new byte[0]:Files.readAllBytes(Paths.get(a[0]));
        int pc=Integer.parseInt(a[1]),dst=Integer.parseInt(a[2]),table=Integer.parseInt(a[3]),src=Integer.parseInt(a[4]),
            seed=Integer.parseInt(a[5]),oldDst=Integer.parseInt(a[7]),tiles=Integer.parseInt(a[9]),extent=32*tiles;
        Game g=new Game(rom);g.wh(dst-2,0x6a55);g.wh(dst+extent,0x2171);
        for(int i=0;i<4000&&g.R[15]!=pc;i++){
            int key=(g.R[15]&~1)|((g.CPSR&Game.CPSR_T)!=0?1:0);
            if(Program.run(g,key)==0)throw new AssertionError("missing block");
        }
        if(g.R[15]!=pc||g.R[5]!=table+4*tiles||g.R[4]!=dst+extent||g.rh(dst-2)!=0x6a55||g.rh(dst+extent)!=0x2171)
            throw new AssertionError("wrong loop progression or output extent");
        for(int i=0;i<extent;i++)if(g.rb(dst+i)!=(i*7+seed*19&255))throw new AssertionError("misordered pointer tile "+i);
        for(int i=0;i<128;i++){
            int row=Math.min(i>>>5,2);
            if(g.rb(oldDst+i)!=((17*row+7*(i-32*row)+seed)&255))throw new AssertionError("direct path masked");
        }
        if(Program.NO_CARTRIDGE)for(int x:new int[]{src,table,src+extent,table+4*tiles}){
            try{g.rw(x);throw new AssertionError("unscoped indexed graphics");}
            catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        }
        System.out.printf("pc=%x cursor=%x flags=%x\n",g.R[15],g.R[5],g.CPSR);
    }
}
