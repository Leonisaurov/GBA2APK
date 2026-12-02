package com.gba2apk.game;

final class CheckpointPureHalfProbe {
    private static void eq(int x,int y){if(x!=y)throw new AssertionError(x+" != "+y);}
    private static class Window implements CpuCheckpoint.Window {
        final boolean allow;int retirements;
        Window(boolean allow){this.allow=allow;}
        public boolean admit(int key,int cycles){return allow;}
        public boolean retired(CpuCheckpoint.Cursor next,int cycles){retirements++;return true;}
    }
    private static void probe(int pc,boolean thumb,int reg,int offset){
        for(int addr:new int[]{0x04000004,0x04000100,0x04000101,0x04000102,0x04000006,0x04000128,0x04000202,0x05000004,0x080000c0}){
            Game g=new Game(new byte[0]);g.cycle=1006;
            g.wh(0x04000100,0x3210);g.wh(0x04000102,0x80);
            g.R[15]=pc;g.R[reg]=0x6543;g.R[1]=addr-offset;
            int cpsr=g.CPSR;if(thumb)cpsr|=32;g.CPSR=cpsr;
            CpuCheckpoint cpu=new CpuCheckpoint(CpuCheckpoint.Cursor.dispatch(pc,thumb));
            Window denied=new Window(false);
            if(Program.runCheckpoint(g,cpu,denied)!=CpuCheckpoint.Result.YIELDED)throw new AssertionError();
            eq(0,denied.retirements);eq(pc,g.R[15]);eq(pc,cpu.next().pc);eq(0x6543,g.R[reg]);
            Window yes=new Window(true);
            boolean accepted=addr==0x04000004||addr==0x04000100;
            try{Program.runCheckpoint(g,cpu,yes);if(!accepted)throw new AssertionError("invalid address retired");}
            catch(IllegalStateException e){if(accepted||!e.getMessage().contains("media palabra"))throw e;}
            eq(accepted?1:0,yes.retirements);eq(cpsr,g.CPSR);eq(1006,g.cycle);
            eq(accepted?pc+(thumb?2:4):pc,g.R[15]);
            eq(accepted?pc+(thumb?2:4):pc,cpu.next().pc);
            eq(accepted?g.ldrh(addr):0x6543,g.R[reg]);
        }
    }
    public static void main(String[] args){
        probe(0x080000c0,false,0,4);probe(0x08000100,true,2,4);
        for(int pc:new int[]{0x08000120,0x08000130,0x08000140,0x08000150}){
            Game g=new Game(new byte[0]);g.R[15]=pc;
            CpuCheckpoint c=new CpuCheckpoint(CpuCheckpoint.Cursor.dispatch(pc,false));
            if(Program.runCheckpoint(g,c,new Window(true))!=CpuCheckpoint.Result.MISSING)throw new AssertionError("unexpected opcode admission");
        }
        System.out.println("PASS pure LCD status/timer halfword checkpoints; closed windows and unsupported opcodes/addresses do not retire");
    }
}
