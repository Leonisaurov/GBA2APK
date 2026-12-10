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
    private static void eq(int want,int actual,String label){
        if(want!=actual)throw new AssertionError(label+": "+Integer.toHexString(actual));
    }
    private static void registers(){
        Game g=new Game(new byte[0]);
        int ie=IO+0x200,ime=IO+0x208;
        g.wh(ie,0xffff);
        eq(0x3fff,g.ldrh(ie),"IE unused bits");
        g.wb(ie+1,0xe5);
        eq(0x25ff,g.ldrh(ie),"IE high byte and reserved masking");
        g.wh(ime,0xfffe);
        eq(0,g.ldrh(ime),"IME has one bit");
        g.wb(ime,0x83);g.wb(ime+1,0xff);
        eq(1,g.ldrh(ime),"IME ignores reserved low/high writes");
        g.wh(ime,0);
        g.wh(IO+4,8);
        g.wh(KEYCNT,0xc001);g.keys(1);
        g.stepLogicFrame(700000);
        eq(IRQ|1,g.ldrh(REG_IF),"key and VBlank can both remain pending with IME off");
        g.wb(REG_IF+1,0x10);
        eq(1,g.ldrh(REG_IF),"ACK in high byte must not clear low flags");
        g.keys(0);g.keys(1);
        g.wb(REG_IF,1);
        eq(IRQ,g.ldrh(REG_IF),"ACK in low byte must not clear high flags");
        g.ww(ie,(IRQ<<16)|0xffff);
        eq(0x3fff,g.rw(ie),"one word updates IE and acknowledges IF without leaking reserved bits");
        System.out.println("PASS IE/IF/IME halfword and byte masks, independent ACK lanes, and combined word access");
    }
    public static void main(String[] args){
        registers();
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
