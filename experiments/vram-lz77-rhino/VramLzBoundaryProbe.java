package com.gba2apk.game;
import java.nio.file.Files;
import java.nio.file.Paths;

public final class VramLzBoundaryProbe {
    static void require(boolean ok,String msg){if(!ok)throw new AssertionError(msg);}
    public static void main(String[] args)throws Exception{
        int n=Integer.parseInt(args[0]),dest=n>=4?0x06017ffc:0x06000600;
        boolean detached=Program.NO_CARTRIDGE,admitted=n==0||n==1||n==4;
        Game g=new Game(detached?new byte[0]:Files.readAllBytes(Paths.get(args[1])));
        try{g.stepLogicFrame(700000);}
        catch(IllegalStateException e){
            if(!detached||admitted||!e.getMessage().contains("cartucho no traducida"))throw e;
            require(g.rw(dest)==0x66554433&&g.rw(dest+4)==0xbbaa9988,"rejected case wrote texture");
            System.out.println("PASS unadmitted VRAM SWI refuses before destination effects");
            return;
        }
        if(!detached){
            require(n==1&&g.rw(dest)==0x7bad4433&&g.rw(dest+4)==0xbbaa0062,
                    "known attached odd-tail mismatch changed");
            System.out.println("KNOWN GAP attached runtime writes zero-padded odd tail unlike mGBA HLE");
            return;
        }
        require(admitted,"unproved case executed");
        require(g.rw(0x02000400+20)==0x7c592ab1,"guest did not complete");
        for(int i=0;i<10;i++)System.out.printf("%08x%s",g.rw(0x02000400+new int[]{0,4,8,12,16,20,0x3c,0x40,0x44,0x48}[i]),i==9?"\n":" ");
    }
}
