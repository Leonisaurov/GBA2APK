package com.gba2apk.game;

public final class RamCopyDiamondProbe {
    public static void main(String[] a){
        int[] dst={Integer.parseInt(a[0]),Integer.parseInt(a[1])};
        int[] value={Integer.parseInt(a[2]),Integer.parseInt(a[3])};
        for(int i=0;i<2;i++){
            Game g=new Game(new byte[0]);g.keys(i==0?1:0);g.stepFrame(700000);
            if(!Program.NO_CARTRIDGE||g.R[7]!=value[i])
                throw new AssertionError("wrong RAM bank for a shared copy instruction");
            g.requireStartupCode(dst[i],2);
            try{g.requireStartupCode(dst[1-i],2);throw new AssertionError("other path installed");}
            catch(IllegalStateException expected){}
        }
        System.out.println("PASS one copy instruction installs only the bank selected by the input branch");
    }
}
