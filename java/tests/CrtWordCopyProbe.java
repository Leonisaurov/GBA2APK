package com.gba2apk.game;

public final class CrtWordCopyProbe {
    private static void rejects(Runnable action){
        try{action.run();}catch(IllegalStateException expected){return;}
        throw new AssertionError("unclassified word or invalid executable range was accepted");
    }
    public static void main(String[] a){
        int dst=Integer.parseInt(a[0]),bytes=Integer.parseInt(a[1]),value=Integer.parseInt(a[2]),end=Integer.parseInt(a[3]);
        Game g=new Game(new byte[0]);
        rejects(()->g.requireStartupCode(dst,4));
        g.stepFrame(700000);
        if(!Program.NO_CARTRIDGE||g.R[7]!=value||g.R[0]!=value||g.R[1]!=end||
                g.R[2]!=dst+bytes||g.R[3]!=(dst+((bytes==8)?1:0))||g.rw(dst+bytes-4)!=value)
            throw new AssertionError("incorrect RAM code, literal, cursors or return state");
        rejects(()->g.rw(dst));
        g.wh(dst,0);
        rejects(()->g.requireStartupCode(dst,4));
        System.out.println("PASS a word-copy loop installs translated code and retains its literal without a runtime cartridge");
    }
}
