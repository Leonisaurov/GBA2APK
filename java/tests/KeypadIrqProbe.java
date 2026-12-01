package com.gba2apk.game;

public final class KeypadIrqProbe {
    private static final int IO=0x04000000,REG_IF=IO+0x202,KEYCNT=IO+0x132,COUNTER=0x02000030;
    private static final int IRQ=1<<12;
    private static void count(Game g,int count){
        g.stepFrame(700000);
        if(g.rw(COUNTER)!=count)throw new AssertionError("IRQ count "+g.rw(COUNTER)+" expected "+count);
    }
    private static void pending(Game g,boolean wanted){
        if(((g.rh(REG_IF)&IRQ)!=0)!=wanted)throw new AssertionError("wrong keypad pending flag");
    }
    public static void main(String[] args){
        Game g=new Game(new byte[0]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError();
        count(g,0);
        g.keys(1);pending(g,false);
        // KEYINPUT is active-low and read-only, KEYCNT masks unused bits.
        g.ww(IO+0x130,0x7c030000);
        if(g.keysRegister()!=0x3fe||g.rh(KEYCNT)!=0x4003)throw new AssertionError("keypad register readback");
        pending(g,true);
        g.wh(IO+0x208,1);count(g,0);pending(g,true);
        g.wh(IO+0x208,0);g.wh(IO+0x200,IRQ);count(g,0);pending(g,true);
        g.wh(IO+0x208,1);count(g,1);pending(g,false);
        count(g,2); // A held OR button can request again after ACK.
        g.keys(4);count(g,2);pending(g,false);
        g.keys(1);
        g.wb(KEYCNT+1,0xfc);
        if(g.rh(KEYCNT)!=0xc003)throw new AssertionError("KEYCNT high byte did not merge");
        g.wh(REG_IF,IRQ);
        count(g,2); // AND does not match A alone.
        g.keys(3);pending(g,true);count(g,3);pending(g,false);
        g.keys(3);count(g,3);
        g.keys(2);count(g,3);
        g.keys(7);count(g,4); // Unselected keys don't disqualify matching A+B.
        g.keys(0);g.keys(2);
        g.wh(KEYCNT,0xc002);count(g,5); // Selection changes while B is held.
        g.wh(KEYCNT,0x8002);g.keys(0);g.keys(2);count(g,5);
        g.wh(KEYCNT,0x4000);g.keys(0x3ff);count(g,5);
        System.out.println("PASS keypad IRQ OR/AND selections, masking, pending ACK and actual translated IRQ handler");
    }
}
