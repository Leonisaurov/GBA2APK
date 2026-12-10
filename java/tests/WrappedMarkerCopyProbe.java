package com.gba2apk.game;
import java.nio.file.Files;
import java.nio.file.Paths;
public final class WrappedMarkerCopyProbe {
    static void until(Game g,int pc) {
        for(int i=0;i<2000;i++){
            if(g.R[15]==pc)return;
            int key=(g.R[15]&~1)|((g.CPSR&Game.CPSR_T)!=0?1:0);
            if(Program.run(g,key)==0)throw new AssertionError("missing block "+Integer.toHexString(key));
        }
        throw new AssertionError("copy did not return");
    }
    public static void main(String[] a)throws Exception{
        byte[] rom=Program.NO_CARTRIDGE?new byte[0]:Files.readAllBytes(Paths.get(a[0]));
        int caller=Integer.parseInt(a[1]),done=Integer.parseInt(a[2]),obj=Integer.parseInt(a[3]),slot=Integer.parseInt(a[4]),
            size=Integer.parseInt(a[5]),off=Integer.parseInt(a[6]),src=Integer.parseInt(a[7]),canary=0xe192;
        Game g=new Game(rom);int digits=g.R[13]-208+4;g.R[11]=slot;g.ww(slot,obj);g.ww(obj-4,((size+3)&~3)+8);
        g.wh(obj+off-2,canary);g.wh(obj+off+10,canary);
        until(g,caller);
        for(int i=0;i<100;i++) {
            String n=Integer.toString(100+i).substring(1);
            if(g.rb(digits+2*i)!=n.charAt(0)||g.rb(digits+2*i+1)!=n.charAt(1))throw new AssertionError("digit scope masked");
        }
        if(g.rb(digits+200)!=0)throw new AssertionError("no digit NUL");
        until(g,done);
        for(int i=0;i<8;i++)if(g.rb(obj+off+i)!=a[8].charAt(i))throw new AssertionError("bad marker");
        if(g.rb(obj+off+8)!=0||g.rh(obj+off-2)!=canary||g.rh(obj+off+10)!=canary||
            g.R[1]!=src+8||g.R[0]!=obj+off)throw new AssertionError("writebacks, NUL or bounds");
        if(Program.NO_CARTRIDGE){
            Game bad=new Game(rom);bad.R[11]=slot;bad.ww(slot,obj);
            until(bad,caller);bad.ww(obj-4,8);bad.ww(obj+off,0x21458932);
            try{until(bad,done);throw new AssertionError("wrong heap header allowed");}
            catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
            if(bad.rw(obj+off)!=0x21458932)throw new AssertionError("bad header partially wrote");
            try{g.rw(src);throw new AssertionError("unscoped marker");}
            catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        }
        System.out.printf("marker+digits offsets %x r0=%x r1=%x flags=%x\n",off,g.R[0],g.R[1],g.CPSR);
    }
}
