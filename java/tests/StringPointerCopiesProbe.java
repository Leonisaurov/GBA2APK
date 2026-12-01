package com.gba2apk.game;
public final class StringPointerCopiesProbe {
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detached required");
        Game g=new Game(new byte[0]);
        int stack=Integer.parseInt(args[0]),src=Integer.parseInt(args[1]),count=args.length-2;
        g.ww(stack-4,0x711a871b);g.ww(stack+4*count,0x89112703);
        g.stepLogicFrame(700000);
        for(int i=0;i<count;i++)
            if(g.rw(stack+4*i)!=Integer.parseInt(args[i+2]))throw new AssertionError("pointer "+i);
        if(g.R[src]!=Integer.parseInt(args[args.length-1])||g.rw(stack-4)!=0x711a871b||g.rw(stack+4*count)!=0x89112703)
            throw new AssertionError("writeback, scalar tail or stack guards");
        System.out.println("PASS "+count+" typed string references, original Thumb writeback and unaltered stack guards");
    }
}
