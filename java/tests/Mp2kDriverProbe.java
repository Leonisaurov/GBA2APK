package com.gba2apk.game;
public final class Mp2kDriverProbe {
    public static void main(String[] args){
        int fn=Integer.parseInt(args[0]),score=Integer.parseInt(args[1]),key=Integer.parseInt(args[2]),
            runningKey=Integer.parseInt(args[3]),ram=0x02002000;
        Game g=new Game(new byte[0]);
        g.R[5]=ram;g.R[15]=fn;g.CPSR|=32;g.ww(ram+64,score);
        if(!Program.NO_CARTRIDGE||Program.run(g,fn|1)==0||g.R[1]!=0xd1||g.R[15]!=fn+12)
            throw new AssertionError("explicit score event");
        g.R[15]=fn;g.ww(ram+64,score+4);g.wb(ram+7,0xd1);
        if(Program.run(g,fn|1)==0||g.R[1]!=0xd1||g.R[15]!=fn+22)
            throw new AssertionError("inherited score event");
        if(NativeMp2kTrack.read0(g,score+1,2)!=key||NativeMp2kTrack.read0(g,score+4,1)!=runningKey||
           NativeMp2kTrack.read0(g,score+4,2)!=runningKey||NativeMp2kTrack.read0(g,ram+7,1)!=0xd1)
            throw new AssertionError("typed score or RAM fallback");
        for(int[] p:new int[][]{{score+1,1},{score,2},{score+4,4},{score-1,7}}){
            try{NativeMp2kTrack.read0(g,p[0],p[1]);throw new AssertionError("unmatched read");}
            catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        }
        System.out.println("PASS MP2K explicit/running driver events, typed operands and passthrough for RAM tracks");
    }
}
