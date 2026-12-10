package com.gba2apk.game;
public final class Probe {
    public static void main(String[] args){
        Game g=new Game(new byte[0]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detached only");
        g.stepLogicFrame(700000);
        int[] expected={args[0].equals("1")?0x129:0x127,2,0x03001008,0x61};
        for(int i=0;i<4;i++)if(g.rw(0x02000100+4*i)!=expected[i])
            throw new AssertionError("wrong callback order, count, cursor or return");
        if(g.rw(0x03001004)!=Integer.parseInt(args[1]))
            throw new AssertionError("the executed target was not the expected live slot");
        System.out.println("PASS detached F1 counted callback order, live IWRAM slot and exact return");
    }
}
