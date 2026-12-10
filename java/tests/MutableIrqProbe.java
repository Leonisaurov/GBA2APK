package com.gba2apk.game;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

public final class MutableIrqProbe {
    private static final int MAIN=0x08000101, HANDLER=0x08000200, RESUME=0x0800025c;
    private static final int VBL_CB=0x08000301, OLD_KEY_CB=0x08000321, NEW_KEY_CB=0x08000341;
    private static final int IO=0x04000000, IE=IO+0x200, IF=IE+2, IME=IE+8;
    private static final int TABLE=0x03001000, KEY_SLOT=TABLE+60, VECTOR=0x03fffffc;
    private static final int VBL=1, KEY=1<<12;

    private static void eq(int expected,int actual,String what){
        if(expected!=actual)throw new AssertionError(what+": expected 0x"+
            Integer.toHexString(expected)+", got 0x"+Integer.toHexString(actual));
    }
    private static void run(int main,int original){
        Game g=new Game(new byte[0]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("test must run detached");
        g.ww(VECTOR,HANDLER);
        g.ww(TABLE,VBL_CB);
        g.ww(KEY_SLOT,OLD_KEY_CB);
        g.wh(IO+4,8); // VBlank request
        g.wh(IO+0x132,0xc001);g.keys(1); // edge-triggered keypad request
        g.stepLogicFrame(700000); // IME disabled: retain both requests
        eq(MAIN&~1,g.pc(),"main PC");eq(VBL|KEY,g.rh(IF),"both sources pending");
        eq(0x1f,g.CPSR&31,"main mode");
        g.wh(IO+4,0); // no repeating VBlank requests
        g.wh(IE,VBL|KEY);g.wh(IME,1);
        g.R[15]=main&~1;g.psr(original);
        g.R[13]=0x03007000;
        for(int r:new int[]{0,1,2,3,12,14})g.R[r]=0x32100000+r;
        final List<Integer> trace=new ArrayList<>();
        g.blockObserver=pc->{
            switch(pc){
                case HANDLER:
                    trace.add(pc);
                    eq(0x92,g.CPSR&0xbf,"ARM IRQ mode and IRQ masked");
                    eq(original,g.mrs(1),"IRQ saved original status");
                    eq(Game.IRQ_RETURN,g.R[14],"BIOS return address");
                    break;
                case VBL_CB: case NEW_KEY_CB:
                    trace.add(pc);
                    eq(0xbf,g.CPSR&0xbf,"Thumb System mode and IRQ masked");
                    eq(RESUME,g.R[14],"ARM callback continuation");
                    eq(pc==VBL_CB?VBL:KEY,g.R[0],"single acknowledged IRQ argument");
                    eq(pc==VBL_CB?KEY:0,g.rh(IF),"other source still pending or consumed");
                    break;
                case OLD_KEY_CB: throw new AssertionError("stale IWRAM callback ran");
                case RESUME:
                    trace.add(pc);
                    eq(0x9f,g.CPSR&0xbf,"ARM System continuation");
                    break;
                case Game.IRQ_RETURN: trace.add(pc);break;
                default: if(pc==main)eq(original,g.CPSR,"resume original flags, ISA and mode");
            }
        };
        g.stepLogicFrame(700000);
        List<Integer> expected=Arrays.asList(HANDLER,VBL_CB,RESUME,Game.IRQ_RETURN,
            HANDLER,NEW_KEY_CB,RESUME,Game.IRQ_RETURN);
        if(!trace.equals(expected))throw new AssertionError("dispatch trace "+trace);
        eq(NEW_KEY_CB,g.rw(KEY_SLOT),"mutable callback publication");
        eq(VBL|KEY,g.rh(0x03007ff8),"accumulated BIOS IRQ flags");
        eq(0,g.rh(IF),"both requests acknowledged");
        eq(main&~1,g.pc(),"final main PC");eq(original,g.CPSR,"final CPSR");
        eq(0x03007000,g.R[13],"main SP");
        for(int r:new int[]{0,1,2,3,12,14})eq(0x32100000+r,g.R[r],"main register "+r);
    }
    public static void main(String[] args){
        run(MAIN,0xa000003f); // Thumb / System
        run(0x08000120,0x50000010); // ARM / User
        System.out.println("PASS mutable IRQ callbacks, simultaneous pending flags and ARM/User + Thumb/System restoration");
    }
}
