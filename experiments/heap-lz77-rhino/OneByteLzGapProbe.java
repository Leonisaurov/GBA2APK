package com.gba2apk.game;
import java.nio.file.Files;
import java.nio.file.Paths;
public final class OneByteLzGapProbe {
    public static void main(String[] args)throws Exception{
        boolean detached=Program.NO_CARTRIDGE;
        Game g=new Game(detached?new byte[0]:Files.readAllBytes(Paths.get(args[0])));
        int dst=0x02005400;
        g.ww(0x03006100,dst);
        g.wb(dst-1,0x5e);g.wb(dst+1,0x5f);
        try{g.stepFrame(700000);}
        catch(IllegalStateException e){
            if(!detached||!e.getMessage().contains("cartucho no traducida"))throw e;
            if(g.rb(dst-1)!=0x5e||g.rb(dst)!=0||g.rb(dst+1)!=0x5f)throw new AssertionError("gap wrote destination");
            System.out.println("KNOWN GAP detached rejects source-owned one-byte WRAM LZ77 before destination effects");
            return;
        }
        if(detached)throw new AssertionError("known gap closed: update fixture");
        if(g.R[7]!=0x79||g.rw(0x03006104)!=1||g.rb(dst)!=0xad||g.rb(dst-1)!=0x5e||g.rb(dst+1)!=0x5f)
            throw new AssertionError("attached one-byte expansion mismatch");
        System.out.println("PASS attached guest expands exactly one byte with both canaries intact");
    }
}
