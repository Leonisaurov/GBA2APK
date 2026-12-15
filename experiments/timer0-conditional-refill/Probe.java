package com.gba2apk.game;

import java.nio.file.Files;
import java.nio.file.Paths;

final class ConditionalTimerRefillProbe {
    public static void main(String[] args)throws Exception{
        if(!Program.NO_CARTRIDGE)throw new AssertionError("expected detached");
        final int wait=Integer.decode(args[1]),out=Integer.decode(args[2]),timer=0x04000100;
        for(String line:Files.readAllLines(Paths.get(args[0]))){
            String[] fields=line.split(" ");
            int k=Integer.parseUnsignedInt(fields[0],16),z=Integer.parseInt(fields[1]);
            Game g=new Game(new byte[0]);
            g.R[15]=k&~1;g.CPSR=0xdf|((k&1)<<5)|(z<<30);
            g.R[0]=out;g.R[1]=timer;g.R[3]=0x1234;g.R[4]=0;
            g.wh(0x04000204,wait);g.wh(timer,0x4000);g.wh(timer+2,0x80);
            g.stepLogicFrame(400000);
            if(g.rh(out+4)!=0x1234)throw new AssertionError("incomplete "+line);
            System.out.printf("%d %d %d%n",g.rh(out),g.rh(out+2),g.R[4]);
        }
    }
}
