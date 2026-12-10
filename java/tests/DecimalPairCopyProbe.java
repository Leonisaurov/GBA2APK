package com.gba2apk.game;

public final class DecimalPairCopyProbe {
    private static void missing(Runnable action){
        try{action.run();throw new AssertionError("unproved decimal-pair access succeeded");}
        catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
    }
    public static void main(String[] args){
        int done=Integer.parseInt(args[0]),link=Integer.parseInt(args[1]),src=Integer.parseInt(args[2]),
            bank=Integer.parseInt(args[3]),reject=Integer.parseInt(args[4]);
        Game g=new Game(new byte[0]);
        int d=g.R[13]-208+4;
        // Ordinary scratch receiver for the setup immediately before
        // the re-ordered sequence. The old caller does not use this.
        g.R[3]=0x02006000;g.R[10]=0x02006020;
        g.ww(g.R[10],0x02006040);
        g.wb(d-1,0x6a);g.wb(d+201,0x4b);
        for(int i=0;i<201;i++)g.wb(d+i,0x55);
        if(reject!=0){
            missing(()->g.stepLogicFrame(700000));
            if(g.rb(d)!=0x55)throw new AssertionError("raw/malformed arch copy wrote bytes");
            System.out.println("PASS malformed table falls back without writing destination");
            return;
        }
        g.stepLogicFrame(700000);
        if((g.R[15]!=done&&g.R[15]!=done-2)||g.R[0]!=d||g.R[1]!=src+200||g.R[2]!=0x80000000||g.R[6]!=d)
            throw new AssertionError(String.format("bad PC %x (expected %x), d %x, R0 %x, R1 %x, R2 %x, R6 %x",g.R[15],done,d,g.R[0],g.R[1],g.R[2],g.R[6]));
        for(int i=0;i<100;i++){
            String s=Integer.toString(100+i).substring(1);
            if(g.rb(d+i*2)!=s.charAt(0)||g.rb(d+i*2+1)!=s.charAt(1))
                throw new AssertionError("bad decimal digit pair "+i);
        }
        if(g.rb(d+200)!=0||g.rb(d-1)!=0x6a||g.rb(d+201)!=0x4b)
            throw new AssertionError("bad NUL or bounds");
        missing(()->g.rw(src));missing(()->g.rw(src+196));
        g.CPSR&=~(Game.CPSR_T|Game.N|Game.V);
        g.R[15]=bank+72;g.R[13]=d-40;g.R[14]=bank+228;g.R[0]=d;g.R[1]=src;g.R[2]=169;
        g.ww(g.R[13]+28,d);g.ww(g.R[13]+32,link+2); // changed actual caller
        missing(()->Program.run(g,bank+72));
        if(g.R[1]!=src)throw new AssertionError("wrong link partial writeback");
        g.ww(g.R[13]+32,link);g.R[2]=170;missing(()->Program.run(g,bank+72));
        if(g.R[1]!=src)throw new AssertionError("wrong count partial writeback");
        System.out.println("PASS exact 201-byte decimal table, NUL, guards, continuation and original writeback");
    }
}
