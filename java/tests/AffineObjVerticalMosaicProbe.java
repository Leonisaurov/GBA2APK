package com.gba2apk.game;
import java.nio.file.Paths;
public final class AffineObjVerticalMosaicProbe {
    public static void main(String[] args)throws Exception{
        if(!Program.NO_CARTRIDGE)throw new AssertionError("requires no cartridge");
        Game g=new Game(new byte[0]);
        for(int i=0;i<4;i++)g.stepFrame(700000);
        if(g.rh(0x05000000)!=8)throw new AssertionError("expected ROM address stamp");
        Headless.ppm(g,Paths.get(args[0]).toString());
    }
}
