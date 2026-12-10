package com.gba2apk.game;
public final class CountedObjectBytePairsProbe {
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("expected detached code");
        int count=Integer.parseInt(args[0]),a=Integer.parseInt(args[1]),b=Integer.parseInt(args[2]),
            flag=Integer.parseInt(args[3]),ret=Integer.parseInt(args[4]),owner=0x02001600,rows=0x03002000;
        Game g=new Game(new byte[0]);
        g.R[0]=owner;g.R[14]=ret|1;
        for(int i=0;i<count+1;i++){
            g.ww(owner+32+4*i,rows+80*i);
            g.wh(rows+80*i+a,0xabcd);g.wh(rows+80*i+b,0x4321);g.wb(rows+80*i+flag,0x08);
        }
        g.stepFrame(700000);
        if(g.R[15]!=ret+2||g.R[7]!=0x77||(g.CPSR&32)==0)throw new AssertionError("missing return");
        for(int i=0;i<count;i++){
            int row=rows+80*i;
            if(g.rh(row+a)!=(13+i*19)||g.rh(row+b)!=(210-i*11)||g.rb(row+flag)!=0x48)
                throw new AssertionError("bad pair");
        }
        int extra=rows+80*count;
        if(g.rh(extra+a)!=0xabcd||g.rh(extra+b)!=0x4321||g.rb(extra+flag)!=0x08)
            throw new AssertionError("overran the pair table");
        System.out.println("PASS unsigned pair stores, exact count and Thumb return without ROM");
    }
}
