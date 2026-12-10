package com.gba2apk.game;
public final class InlineAllocatedAsciiProbe {
    private static void missing(Runnable action){
        try{action.run();throw new AssertionError("cartridge read unexpectedly permitted");}
        catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
    }
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("requires detached execution");
        int obj=Integer.parseInt(args[0]),objReg=Integer.parseInt(args[1]),srcReg=Integer.parseInt(args[2]),
            dstReg=Integer.parseInt(args[3]),offset=Integer.parseInt(args[4]),size=Integer.parseInt(args[5]),
            copy=Integer.parseInt(args[6]),source=Integer.parseInt(args[7]);
        String data=args[8];
        Game g=new Game(new byte[0]);
        g.ww(obj-12,0x12345678);g.ww(obj+size,0x23456789);
        g.stepFrame(700000);
        for(int i=0;i<data.length();i++)if(g.rb(obj+offset+i)!=data.charAt(i))
            throw new AssertionError("wrong copied byte "+i);
        if(g.rb(obj+offset-1)!=0||g.rb(obj+offset+8)!=0||g.rb(obj+offset+9)!=0||
            g.reg(srcReg)!=0||g.reg(dstReg)!=obj+offset+8||g.rw(obj-12)!=0x12345678||g.rw(obj+size)!=0x23456789)
            throw new AssertionError("NUL, register writeback or neighboring bytes mismatch");
        missing(()->g.rb(source));
        missing(()->g.rb(source+8));
        for(int bad:new int[]{obj,obj+4,0x0203fff8}){
            Game spoof=new Game(new byte[0]);spoof.R[objReg]=bad;spoof.R[15]=copy&~1;spoof.CPSR|=Game.CPSR_T;
            spoof.ww(obj-4,8);spoof.ww(obj+offset,0xa55aa55a);
            missing(()->Program.run(spoof,copy));
            if(spoof.rw(obj+offset)!=0xa55aa55a)throw new AssertionError("invalid allocation caused partial copy");
        }
        System.out.println("PASS allocated inline ASCII, original dual writebacks, exact NUL and rejected stale runtime allocation");
    }
}
