package com.gba2apk.game;

import java.lang.reflect.Method;

/**
 * Independent MMIO expectations for the actual detached JVM Game bus.
 * No title, profile, checkpoint or cartridge contents are used.
 */
public final class ArmThumbMmioTimerProbe {
    private static final int TM=0x04000100, IE=0x04000200, IF=IE+2, IME=IE+8;
    private static final int KEY=0x04000130;
    private static int checks;
    private static void eq(String what,int expected,int actual) {
        checks++;
        if(expected!=actual)
            throw new AssertionError(what+": expected 0x"+Integer.toHexString(expected)+
                ", got 0x"+Integer.toHexString(actual));
    }
    private static void step(Game g,int cycles)throws Exception {
        Method advance=Game.class.getDeclaredMethod("advance",int.class);
        advance.setAccessible(true);
        advance.invoke(g,cycles);
    }
    private static Game detached(){return new Game(new byte[0]);}
    private static int timer(int ch){return TM+ch*4;}

    private static void typedTimerWidths()throws Exception {
        int[] divisors={1,64,256,1024};
        for(int ch=0;ch<4;ch++)for(int scale=0;scale<4;scale++){
            Game g=detached(); int base=timer(ch);
            int quantum=divisors[scale]; String prefix=ch+":"+scale;
            // A word transaction sets reload first, then enables the timer.
            g.ww(base,((0xc0|scale)<<16)|0xfffe);
            eq("word split/order "+prefix,((0xc0|scale)<<16)|0xfffe,g.rw(base));
            g.wb(base,0xa5);g.wb(base+1,0x12);
            eq("reload byte lanes do not change the current counter "+prefix,0xfffe,g.rh(base));
            g.wb(base+3,0xff);
            eq("timer control upper byte is ignored "+prefix,0xc0|scale,g.rh(base+2));
            if(quantum>1){
                step(g,quantum-1);
                eq("before initial prescale boundary "+prefix,0xfffe,g.rh(base));
                step(g,1);
            }else step(g,1);
            eq("last count before overflow "+prefix,0xffff,g.rh(base));
            eq("no early interrupt "+prefix,0,g.rh(IF));
            step(g,quantum);
            eq("overflow reads reconstructed mixed byte latch "+prefix,0x12a5,g.rh(base));
            eq("timer interrupt routes to its own IF bit "+prefix,1<<(3+ch),g.rh(IF));
            g.wb(base+2,scale);
            step(g,quantum+1);
            eq("disabled timer retains counter "+prefix,0x12a5,g.rh(base));
            g.wh(base,0x3456);
            eq("disabled reload separate from counter "+prefix,0x12a5,g.rh(base));
            g.wb(base+2,0x80|scale);
            eq("enable edge reloads full new halfword "+prefix,0x3456,g.rh(base));
            g.wh(IF,1<<(3+ch));
            eq("new enable alone does not trigger IRQ "+prefix,0,g.rh(IF));
        }
    }

    private static void cascadeAndIrqWidths()throws Exception {
        for(int prescale=0;prescale<4;prescale++){
            Game g=detached();
            g.wh(IE,0xffff); g.wh(IME,0xffff);
            eq("IE reserved bits",0x3fff,g.rh(IE));
            eq("IME reserved bits",1,g.rh(IME));
            g.wh(KEY+2,0x4001); g.keys(1);
            eq("keypad IRQ uses IF high lane",0x1000,g.rh(IF));
            // Counter zero cannot cascade, but the other three can.
            g.ww(TM,0x00c4fffe);
            eq("TM0 masks cascade bit",0xc0,g.rh(TM+2));
            for(int ch=1;ch<=3;ch++)g.ww(timer(ch),((0xc4|prescale)<<16)|(ch==1?0xfffe:0xffff));
            step(g,1);
            eq("before first overflow",0x1000,g.rh(IF));
            eq("no independent ticks on TM1",0xfffe,g.rh(timer(1)));
            step(g,1);
            eq("first cascade increments but does not overflow TM1",0xffff,g.rh(timer(1)));
            eq("TM2 waits for TM1 overflow",0xffff,g.rh(timer(2)));
            eq("single timer IRQ joins earlier keypad IRQ",0x1008,g.rh(IF));
            g.wb(IF+1,0x20);
            eq("write-one-clear ignores other high bits",0x1008,g.rh(IF));
            g.wb(IF,0x08);
            eq("low IF write preserves high lane",0x1000,g.rh(IF));
            step(g,2);
            eq("one cascading overflow per linked timer",0x1078,g.rh(IF));
            g.ww(IE,0x10080010);
            eq("paired word independently updates IE and W1C IF",0x00700010,g.rw(IE));
            g.wb(IF+1,0xff);
            eq("high IF write preserves low timer bits",0x0070,g.rh(IF));
            g.wh(IF,0x0070);
            eq("halfword IF write clears matching bits only",0,g.rh(IF));
        }
    }

    public static void main(String[] args)throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("JVM fixture must be detached");
        typedTimerWidths();
        cascadeAndIrqWidths();
        System.out.println("PASS "+checks+" timer MMIO/IRQ width, prescale and cascade checks without runtime ROM");
    }
}
