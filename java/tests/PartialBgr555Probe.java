package com.gba2apk.game;
import java.nio.file.Files;
import java.nio.file.Paths;
public final class PartialBgr555Probe {
    static void until(Game g,int pc){
        for(int i=0;i<8000;i++){
            if(g.R[15]==pc)return;
            int k=(g.R[15]&~1)|((g.CPSR&Game.CPSR_T)!=0?1:0);
            if(Program.run(g,k)==0)throw new AssertionError("missing block "+Integer.toHexString(k));
        }
        throw new AssertionError("palette loop did not terminate");
    }
    static Game setup(byte[] rom,int off,int pal){
        int obj=0x02005280;Game g=new Game(rom);g.ww(g.R[13]+4,obj);
        g.ww(obj-4,((off+129)&~3)+8);
        g.wh(obj+off-2,0x519a);g.wh(obj+off+126,0x519a);
        for(int i=0;i<3;i++)g.wh(pal+32*i+6,0x519a);
        return g;
    }
    public static void main(String[] a)throws Exception{
        byte[] rom=Program.NO_CARTRIDGE?new byte[0]:Files.readAllBytes(Paths.get(a[0]));
        int entry=Integer.parseInt(a[1]),stop=Integer.parseInt(a[2]),base=Integer.parseInt(a[3]),
            src2=Integer.parseInt(a[4]),off=Integer.parseInt(a[5]),pal=Integer.parseInt(a[6]),
            seed=Integer.parseInt(a[7]),obj=0x02005280;
        Game g=setup(rom,off,pal);until(g,stop);
        for(int m=0;m<3;m++){
            for(int r=0;r<7;r++)for(int c=0;c<3;c++)
                if(g.rh(obj+off+42*m+6*r+c*2)!=((1+seed*4+r+c*2)*321&32767))throw new AssertionError("wrong primary row");
            for(int c=0;c<3;c++)if(g.rh(pal+32*m+c*2)!=((9+seed*4+c*2)*321&32767))throw new AssertionError("bad secondary palette");
            if(g.rh(pal+32*m+6)!=0x519a)throw new AssertionError("copied palette padding");
        }
        if(g.rh(obj+off-2)!=0x519a||g.rh(obj+off+126)!=0x519a)throw new AssertionError("bad owner bounds");
        if(Program.NO_CARTRIDGE){
            Game bad=setup(rom,off,pal);until(bad,entry);bad.ww(obj-4,8);
            try{until(bad,stop);throw new AssertionError("bad owner header admitted");}
            catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
            if(bad.rh(obj+off)!=0)throw new AssertionError("wrong owner partially wrote");
            for(int p:new int[]{base,base+6,src2,src2+6}){
                try{g.rh(p);throw new AssertionError("unscoped palette");}
                catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
            }
        }
        System.out.printf("pc=%x r6=%x r8=%x r9=%x cpsr=%x\n",g.R[15],g.R[6],g.R[8],g.R[9],g.CPSR);
    }
}
