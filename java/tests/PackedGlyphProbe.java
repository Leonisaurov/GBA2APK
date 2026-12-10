package com.gba2apk.game;

public final class PackedGlyphProbe {
    public static void main(String[] args){
        int n=Integer.parseInt(args[0]),base=0x02001200;
        for(int slot:new int[]{0,1,7,47,95,-1,96}){
            Game g=new Game(new byte[0]);g.R[2]=slot+32;g.R[8]=base;
            if(slot<0||slot>=96){
                try{g.stepFrame(700000);throw new AssertionError("out-of-range glyph exposed");}
                catch(IllegalStateException e){if(!e.getMessage().contains("glifo empaquetado fuera"))throw e;}
                continue;
            }
            g.stepFrame(700000);
            if(!Program.NO_CARTRIDGE||g.rw(base)!=(slot==0?0:0xaa000000|(slot<<8)|n)||
                g.rw(base+4)!=(slot==0?0:0x55000000|(n<<16)|slot)||g.R[0]!=8||g.R[2]!=slot+32)
                throw new AssertionError("glyph words or caller effects lost");
        }
        System.out.println("PASS packed glyph halves survive the translated consumer and out-of-range reads fail");
    }
}
