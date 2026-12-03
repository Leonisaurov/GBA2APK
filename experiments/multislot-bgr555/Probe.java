package com.gba2apk.game;
import java.nio.file.Files;
import java.nio.file.Paths;
public final class Probe {
    public static void main(String[] a)throws Exception{
        int stop=Integer.parseInt(a[1]),dst=Integer.parseInt(a[2]),src=Integer.parseInt(a[3]),bytes=Integer.parseInt(a[4]);
        Game g=new Game(Program.NO_CARTRIDGE?new byte[0]:Files.readAllBytes(Paths.get(a[0])));
        for(int i=0;i<512;i++)g.wh(0x05000000+i*2,0x5249);
        PartialBgr555Probe.until(g,stop);
        long proof=17;
        for(int i=0;i<512;i++){
            int at=0x05000000+i*2,off=at-dst;
            int expected=off>=0&&off<bytes?Integer.parseInt(a[5+off/2]):0x5249;
            if(g.rh(at)!=expected)throw new AssertionError("palette mismatch at "+Integer.toHexString(at));
            proof=proof*31+g.rh(at);
        }
        if(g.R[0]!=dst+bytes||g.R[1]!=src+bytes||g.R[2]!=0)throw new AssertionError("copy lost writeback");
        if(Program.NO_CARTRIDGE)for(int s:new int[]{src,src+bytes-2}){
            try{g.rh(s);throw new AssertionError("unscoped palette read");}
            catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        }
        System.out.printf("PRAM=%016x out=%x,%x,%x flags=%x%n",proof,g.R[0],g.R[1],g.R[2],g.CPSR);
    }
}
