package com.gba2apk.game;

public final class PcLocalSlotProbe {
    public static void main(String[] args){
        int i=Integer.parseInt(args[0]);
        Game g=new Game(new byte[0]);
        int sp=g.R[13],base=0x02001200;
        g.R[9+i]=base;
        g.stepFrame(700000);
        if(!Program.NO_CARTRIDGE||g.R[7]!=0x60+i||((g.CPSR&0x20)!=0)!=(i>=2))
            throw new AssertionError("local synthesized address did not run");
        if(i==0&&(g.R[9]!=base+32||g.rw(base)!=0x080001a0)
          ||i==1&&(g.R[10]!=base||g.rw(base-16)!=0x080001c4)
          ||i>=2&&g.R[13]!=sp)throw new AssertionError("memory or writeback was bypassed "+Integer.toHexString(g.R[9])+" "+Integer.toHexString(g.R[10])+" "+Integer.toHexString(g.rw(base))+" "+Integer.toHexString(g.rw(base-16)));
        System.out.println("PASS a PC-relative target survives a real local ARM store/load or Thumb stack round trip");
    }
}
