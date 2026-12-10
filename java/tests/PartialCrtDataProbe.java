package com.gba2apk.game;

public final class PartialCrtDataProbe {
    public static void main(String[] args){
        int ram=Integer.parseInt(args[0]);
        Game g=new Game(new byte[0]);g.stepFrame(700000);
        if(g.rw(ram+4)!=4||g.rw(ram+12)!=6||g.rw(ram+0x48)!=26||g.rw(ram+0x4c)!=0)
            throw new AssertionError("modeled fields or typed zero missing");
        for(int off:new int[]{0,0x14,0x50,0x54}){
            try{g.rw(ram+off);throw new AssertionError("unknown original field was reported as data");}
            catch(IllegalStateException expected){if(!expected.getMessage().contains("no convertido"))throw expected;}
        }
        g.ww(ram+0x54,0x5271c44f);
        if(g.rw(ram+0x54)!=0x5271c44f||g.rw(ram+0x48)!=26)
            throw new AssertionError("live writes did not replace the unavailable data");
        System.out.println("PASS partial data preserves modeled fields and refuses unclassified bytes until overwritten");
    }
}
