package com.gba2apk.game;
public final class Probe {
    public static void main(String[] args){
        Game g=new Game(new byte[0]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("expected detached JVM");
        try{g.stepLogicFrame(70000);}
        catch(IllegalStateException e){
            if(!e.getMessage().contains("lectura de cartucho no traducida")||g.rw(0x02000100)!=1||
                g.rw(0x02000104)!=0||g.rw(0x02000108)!=0||g.rw(0x0200010c)!=0)throw e;
            System.out.println("GAP detached JVM rejected first table read before any callback: "+e.getMessage());
            return;
        }
        int[] expected={0x12739,0x127,0x12739,0x61};
        for(int i=0;i<4;i++)if(g.rw(0x02000100+4*i)!=expected[i])throw new AssertionError("wrong activation/return order");
        System.out.println("PASS detached JVM callback activation and return order");
    }
}
