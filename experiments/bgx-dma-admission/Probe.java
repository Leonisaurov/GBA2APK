package com.gba2apk.game;
import java.lang.reflect.Field;
import java.util.Arrays;
import java.util.zip.CRC32;
final class Probe {
    static Object field(Game g,String name)throws Exception{
        Field f=Game.class.getDeclaredField(name);f.setAccessible(true);return f.get(g);
    }
    static void need(boolean cond,String what){if(!cond)throw new AssertionError(what);}
    public static void main(String[] args)throws Exception{
        need(Program.NO_CARTRIDGE&&Program.ROM_SHA256.equals("4c27a5091974980b73128bbe5ba86c99ab6779b649352e5973363e0b17dcf304"),"wrong build");
        int[] baseline=null;
        for(String mode:new String[]{"default","ram-optin","video-optin"}){
            Game g=new Game(new byte[0]);
            if(mode.equals("ram-optin"))g.enableExperimentalTimedRamDma();
            if(mode.equals("video-optin"))g.enableExperimentalTimedVideoDma();
            for(int f=0;f<12;f++)g.stepFrame(700000);
            need(g.frames()==12,"frame boundary");
            int[] pixels=g.pixels();
            if(baseline==null)baseline=pixels;else need(Arrays.equals(baseline,pixels),"F12 pixels differ");
            CRC32 hash=new CRC32();
            for(int y=0;y<160;y++)for(int x=0;x<240;x++){
                int v=pixels[y*240+x]&0xffffff;
                need((v==0xffffff)==(x==0),"wrong stripe");
                hash.update(v>>>16);hash.update(v>>>8);hash.update(v);
            }
            int[] t=(int[])field(g,"timedRamControl"), v=(int[])field(g,"timedVideoArmCount");
            TimedDma dma=(TimedDma)field(g,"timedRamDma");
            need((dma==null)==mode.equals("default"),"mode not enabled");
            if(dma!=null){
                need(dma.now()>0,"timed clock did not advance");
                need(t[0]==0&&!dma.queued(0),"unexpected timed DMA0 admission");
            }
            if(mode.equals("video-optin"))need(v[0]==240,"did not see actual count latched");
            System.out.printf("%s F12 CRC32=%08x timed DMA0 admitted=%s video latched count=%s%n",
                    mode,hash.getValue(),t!=null&&t[0]!=0,v==null?"n/a":Integer.toString(v[0]));
        }
    }
}
