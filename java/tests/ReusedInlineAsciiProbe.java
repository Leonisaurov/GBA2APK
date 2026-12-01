package com.gba2apk.game;

import java.nio.file.Files;
import java.nio.file.Paths;

public final class ReusedInlineAsciiProbe {
    private static void missing(Runnable action){
        try{action.run();throw new AssertionError("unproved literal exposed");}
        catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
    }
    public static void main(String[] argv)throws Exception{
        byte[] rom=Program.NO_CARTRIDGE?new byte[0]:Files.readAllBytes(Paths.get(argv[0]));
        int obj=Integer.parseInt(argv[1]),receiver=Integer.parseInt(argv[2]),kept=Integer.parseInt(argv[3]),
            src=Integer.parseInt(argv[4]),dst=Integer.parseInt(argv[5]),temp=Integer.parseInt(argv[6]),
            size=Integer.parseInt(argv[7]),offset=Integer.parseInt(argv[8]),source=Integer.parseInt(argv[9]),
            stop=Integer.parseInt(argv[10]),sentinel=0xcafeb1a5;
        Game g=new Game(rom);
        g.ww(obj+size,sentinel);
        if(Integer.parseInt(argv[12])!=0){
            missing(()->g.stepLogicFrame(700000));
            if(g.rw(obj+offset)!=0)throw new AssertionError("malformed initializer caused a partial write");
            System.out.println("PASS non-terminated resource falls back strictly");
            return;
        }
        g.stepLogicFrame(700000);
        String s=argv[11];
        for(int i=0;i<s.length();i++)if(g.rb(obj+offset+i)!=s.charAt(i))throw new AssertionError("ASCII "+i);
        if(g.rb(obj+offset+8)!=0||g.R[15]!=stop||g.R[src]!=source+8||g.R[kept]!=source||
            g.R[dst]!=obj+offset+8||g.R[temp]!=0||g.R[receiver]!=obj||g.rw(obj+size)!=sentinel)
            throw new AssertionError("source preservation, tail NUL, aligned original writeback or bounds changed");
        System.out.printf("pc=%08x source=%08x kept=%08x dest=%08x flags=%08x\n",g.R[15],g.R[src],g.R[kept],g.R[dst],g.CPSR);
        if(Program.NO_CARTRIDGE){
            missing(()->g.rw(source));missing(()->g.rb(source+8));missing(()->g.rb(source+9));
            Game spoof=new Game(rom);
            spoof.CPSR|=Game.CPSR_T;spoof.R[15]=stop-20;spoof.R[receiver]=obj;
            spoof.ww(obj-4,8);spoof.ww(obj+offset,sentinel);
            missing(()->Program.run(spoof,(stop-20)|1));
            if(spoof.rw(obj+offset)!=sentinel)throw new AssertionError("heap guard permitted a partial write");
        }
    }
}
