package com.gba2apk.game;
import java.nio.file.Files;
import java.nio.file.Paths;

public final class OneByteLz77Probe {
    static void require(boolean ok,String message){if(!ok)throw new AssertionError(message);}
    public static void main(String[] args)throws Exception{
        boolean detached=Program.NO_CARTRIDGE;
        byte[] rom=detached?new byte[0]:Files.readAllBytes(Paths.get(args[2]));
        int cell=Integer.decode(args[0]),source=Integer.decode(args[1]);
        for(int dst:new int[]{0x02005400,0x0203fffc,0}){
            Game g=new Game(rom);
            g.ww(cell,dst);
            if(dst!=0){g.wb(dst-1,0x5e);g.wb(dst+1,0x5f);}
            g.stepFrame(700000);
            require(g.R[7]==0x79&&g.rw(cell+4)==1&&g.R[0]==dst,"guest allocation and size");
            if(dst!=0)require(g.rb(dst)==0xad&&g.rb(dst-1)==0x5e&&g.rb(dst+1)==0x5f,"exact one-byte destination");
        }
        if(detached){
            for(int bad:new int[]{0x0203ffff,0x02040000,0x06000000}){
                Game g=new Game(rom);g.ww(cell,bad);
                try{g.stepFrame(700000);throw new AssertionError("invalid heap destination");}
                catch(IllegalStateException denied){
                    if(!denied.getMessage().contains("cartucho no traducida"))throw denied;
                }
            }
            Game g=new Game(rom);
            for(int n:new int[]{1,5,6,7,8,9}){
                try{g.rb(source+n);throw new AssertionError("source bytes visible outside typed operation");}
                catch(IllegalStateException denied){
                    if(!denied.getMessage().contains("cartucho no traducida"))throw denied;
                }
            }
        }
        System.out.println("PASS exact one-byte output, both canaries, allocation length, bounds, and detached source isolation");
    }
}
