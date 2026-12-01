package com.gba2apk.game;

public final class ThumbCrtCallbackProbe {
    public static void main(String[] args){
        int dest=Integer.parseInt(args[0]),sum=Integer.parseInt(args[1]);
        Game g=new Game(new byte[0]);g.stepFrame(700000);
        if(!Program.NO_CARTRIDGE||g.R[7]!=sum||g.rw(dest)!=Integer.parseInt(args[2])||
            g.rw(dest+4)!=Integer.parseInt(args[3]))
            throw new AssertionError("callback table was not copied and called with the correct ARM/Thumb state");
        System.out.println("PASS CRT moves a typed callback array to RAM; both instruction sets execute without a cartridge");
    }
}
