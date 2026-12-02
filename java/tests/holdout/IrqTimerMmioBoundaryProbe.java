package com.gba2apk.game;

final class IrqTimerMmioBoundaryProbe {
    public static void main(String[] args) {
        if (!Program.NO_CARTRIDGE) throw new AssertionError("not detached");
        Game g=new Game(new byte[0]);
        int[] time={-1,-1};
        g.wordObserver=(read,address,value)-> {
            if(read)return;
            if(time[0]<0&&address==0x04000100&&(value&0x00800000)!=0) time[0]=g.cycle;
            if(time[1]<0&&address==0x04000104) time[1]=g.cycle;
        };
        for(int i=0;i<4;i++)g.stepLogicFrame(300000);
        System.out.printf("%08x %08x %08x %08x %d %d%n",
            g.rw(0x02000600),g.rw(0x02000604),g.rw(0x02000608),g.rw(0x0200060c),time[0],time[1]);
    }
}
