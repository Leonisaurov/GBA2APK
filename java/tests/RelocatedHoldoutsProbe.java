package com.gba2apk.game;
public final class RelocatedHoldoutsProbe {
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("profile-free detached output is required");
        Game g=new Game(new byte[0]);
        int addr=Integer.parseInt(args[0]),up=Integer.parseInt(args[1]),down=Integer.parseInt(args[2]);
        g.ww(addr-4,0x12345678);g.ww(addr+4,0x90abcdef);
        for(int key:new int[]{0,1,1,0,1,0}){
            g.keys(key);
            g.stepFrame(700000);
            if(g.rw(addr)!=(key==0?up:down)||(g.CPSR&Game.CPSR_T)==0||
                    g.rw(addr-4)!=0x12345678||g.rw(addr+4)!=0x90abcdef)
                throw new AssertionError("layout change altered input, state or write bounds");
        }
        System.out.println("PASS layout holdout: ARM entry, Thumb branch/call, keys and RAM stores without ROM");
    }
}
