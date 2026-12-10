package com.gba2apk.game;

public final class ReentrancyProbe {
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detached required");
        int dst=Integer.parseInt(args[0]),slot=Integer.parseInt(args[1]),span=Integer.parseInt(args[2]),
            bss=Integer.parseInt(args[3]),stride=Integer.parseInt(args[4]);
        Game g=new Game(new byte[0]);
        g.ww(bss,0x342bd761);g.ww(bss+3*stride-4,0x92b71813);
        g.stepLogicFrame(700000);
        if(g.rw(slot)!=slot+4||g.rw(slot+4)!=0||g.rw(slot+8)!=bss||
            g.rw(slot+12)!=bss+stride||g.rw(slot+16)!=bss+2*stride||
            g.rw(bss)!=0||g.rw(bss+3*stride-4)!=0)throw new AssertionError("CRT reentrancy fields");
        try{g.rw(dst+span-4);throw new AssertionError("opaque adjacent field was admitted");}
        catch(IllegalStateException correct){}
        g.ww(slot+4,25);
        if(g.rw(slot+4)!=25)throw new AssertionError("runtime errno remains writable");
        System.out.println("PASS detached CRT reentrancy pointers, errno, BSS streams and rejected opaque neighbor");
    }
}
