package com.gba2apk.game;

public final class PcMultiSlotProbe {
    public static void main(String[] args){
        int i=Integer.parseInt(args[0]),base=0x02001200;
        Game g=new Game(new byte[0]);
        g.R[i<2?9+i:i>=4?11:2+i]=base;
        g.stepFrame(700000);
        int target=(i&1)!=0?0x080001c4:0x080001a0;
        if(!Program.NO_CARTRIDGE||g.R[7]!=0x60+i||((g.CPSR&0x20)!=0)!=(i>=2&&i<4))
            throw new AssertionError("multiple-transfer destination not reached");
        boolean correct=i<2?g.R[9+i]==base&&g.rw(base+(i==0?-4:4))==target:
            i>=4?g.R[i==4?3:4]==base+(i==4?64:-64)&&g.rw(base+(i==4?0:-64))==target:
            g.R[i==2?2:1]==base+64&&g.rw(base)==(target|(i==2?0:1));
        if(!correct)throw new AssertionError("wrong stored value, address or writeback");
        System.out.println("PASS multiple register transfer discovers its RAM-loaded PC and preserves actual writeback");
    }
}
