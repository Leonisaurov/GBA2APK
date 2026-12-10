package com.gba2apk.game;

class ScopedProbe {
    private static final int ROW=ScopedPrototype.ROW, ENTRY=ScopedPrototype.ENTRY, CONT=ScopedPrototype.CONT;
    static void eq(int actual,int expected,String where){if(actual!=expected)throw new AssertionError(where+": "+Integer.toHexString(actual)+" != "+Integer.toHexString(expected));}
    static int[] run(boolean irq){
        Game g=new Game(new byte[0]);
        g.ww(ROW+20,ENTRY);
        g.ww(ROW+24,0x10123);
        g.R[13]=0x03007f00;
        g.wh(0x04000200,1<<12);g.wh(0x04000132,0x4001);
        if(irq){g.keys(1);g.keys(0);}
        int[] points={ScopedPrototype.SCHEDULER,ENTRY,ScopedPrototype.OUT,ScopedPrototype.IRQ,ScopedPrototype.RETURN,CONT,ScopedPrototype.CALLER};
        int[] times={-1,-1,-1,-1,-1,-1,-1};
        g.blockObserver=pc->{for(int i=0;i<points.length;i++)if(points[i]==pc&&times[i]<0)times[i]=g.cycle;};
        g.stepLogicFrame(700000);
        for(int i=0;i<times.length;i++)if(i!=3&&times[i]<0)throw new AssertionError("missing point "+i);
        if(irq&&!(times[2]<times[3]&&times[3]<times[4]))throw new AssertionError("IRQ not between effect and return");
        if(!irq)eq(times[3],-1,"no IRQ");
        if(!(times[4]<times[5]&&times[5]<times[6]))throw new AssertionError("return/resume order");
        eq(g.rw(ROW+8),0x7a,"ordinary callee effect");
        eq(g.rw(ROW+16),0x34,"private continuation effect");
        eq(g.rw(ROW+24),0x10123,"canary");
        eq(g.rb(ROW),irq?0x80:0,"IRQ mutation");
        if(ScopedPrototype.open(g))throw new AssertionError("authority retained");
        return times;
    }
    private static Game fake(int k){
        Game g=new Game(new byte[0]);g.CPSR=0x4000003f;g.R[13]=0x03007f00;
        g.R[7]=ROW;g.R[14]=ScopedPrototype.CALLER;g.R[15]=k&~1;g.ww(ROW+20,ENTRY);return g;
    }
    private static void routeToReturn(Game g){
        for(int k:new int[]{ScopedPrototype.SCHEDULER,ENTRY,ScopedPrototype.OUT})
            if(Program.run(g,k)==0)throw new AssertionError("fixture origin rejected");
    }
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        boolean baseline=args.length!=0;
        if(!baseline){
            for(int k:new int[]{ENTRY,CONT}){
                Game g=fake(k);
                eq(Program.run(g,k),0,"forged guest dispatch");
                eq(JavaBlock0.run(g,k),0,"no entry in ordinary dispatcher");
                eq(g.rw(ROW+16),0,"forged state did not touch memory");
            }
            Game wrong=fake(ScopedPrototype.SCHEDULER);wrong.ww(ROW+20,ENTRY+2);
            eq(Program.run(wrong,ScopedPrototype.SCHEDULER),0,"wrong slot");
            Game bypass=fake(ScopedPrototype.SCHEDULER);routeToReturn(bypass);
            bypass.R[15]=CONT&~1;
            eq(Program.run(bypass,CONT),0,"bypassed epilogue");
            Game badSp=fake(ScopedPrototype.SCHEDULER);routeToReturn(badSp);badSp.R[13]-=4;
            eq(Program.run(badSp,ScopedPrototype.RETURN),0,"forged return stack");
            Game badLr=fake(ScopedPrototype.SCHEDULER);routeToReturn(badLr);badLr.R[14]=CONT+2;
            eq(Program.run(badLr,ScopedPrototype.RETURN),0,"forged return address");
            Game wrongMode=fake(ScopedPrototype.SCHEDULER);routeToReturn(wrongMode);
            wrongMode.CPSR=0x40000012;
            eq(Program.run(wrongMode,ScopedPrototype.RETURN),0,"IRQ cannot perform ordinary scoped return");
        }
        int[] a=run(false),b=run(true);
        int delay=b[4]-a[4];
        if(delay<=0)throw new AssertionError("no modeled interrupt delay");
        eq(b[5]-a[5],delay,"continuation delay");
        eq(b[6]-a[6],delay,"caller delay");
        System.out.println("CYCLES "+java.util.Arrays.toString(a)+" "+java.util.Arrays.toString(b));
        if(!baseline)System.out.println("PASS emitted private Thumb entry/continuation, ordinary AOT callee, guest IRQ, and forged dispatch/return negatives; IRQ cycle delta "+delay);
    }
}
