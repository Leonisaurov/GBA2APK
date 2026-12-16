package com.gba2apk.game;

import java.nio.file.Files;
import java.nio.file.Paths;

final class ConditionalTimerRefillProbe {
    private static final class EndWitness extends RuntimeException {
        EndWitness(){super(null,null,false,false);}
    }
    // Exercise only gate admission, not interrupt servicing, DMA or prefetch timing.
    private static void verifyQuietFences(){
        final int source=0x08060040;
        int count=0;
        for(int width:new int[]{2,4}){
            int next=3,first=5,extra=width==4?next:0;
            for(int target:new int[]{0x08060080,0x08060000,0x08060000-width}){
                boolean boundary=(target&0x1ffff)==0||((target+width)&0x1ffff)==0;
                for(String context:new String[]{"quiet","irq-master","dma0-vblank","dma3-hblank",
                    "prefetch","other-wait","word-observer","iwram-observer","wrong-isa","wrong-fetch"}){
                    Game g=new Game(new byte[0]);
                    g.probeBranchFetchBoundary=true;
                    g.CPSR=0xdf|(width==2?0x20:0);
                    switch(context){
                    case "irq-master":g.wh(0x04000208,1);break;
                    case "dma0-vblank":g.wh(0x040000ba,0x9000);break;
                    case "dma3-hblank":g.wh(0x040000de,0xa000);break;
                    case "prefetch":g.wh(0x04000204,0x4000);break;
                    case "other-wait":g.wh(0x04000204,8);break;
                    case "word-observer":g.wordObserver=(r,a,v)->{};break;
                    case "iwram-observer":g.iwramReadObserver=a->{};break;
                    case "wrong-isa":g.CPSR^=0x20;break;
                    }
                    g.startFetchBlock();
                    g.fetchTick("wrong-fetch".equals(context)?source-width:source,width);
                    int before=g.endFetchBlock();
                    if(width==2)g.observedThumbBranch(source,target);
                    else g.observedArmBranch(source,target);
                    int actual=g.endFetchBlock()-before;
                    int expected="quiet".equals(context)?first+next+2*extra-(boundary?first-next:0):0;
                    if(expected!=actual)throw new AssertionError(
                        context+" width="+width+" target="+Integer.toHexString(target)+
                        " expected="+expected+" actual="+actual);
                    count++;
                }
            }
        }
        System.out.println("GBA_TIMER_REFILL_QUIET_FENCES_OK "+count);
    }

    public static void main(String[] args)throws Exception{
        if(!Program.NO_CARTRIDGE)throw new AssertionError("expected detached");
        if(args.length==1&&"--quiet-fences".equals(args[0])){verifyQuietFences();return;}
        final int wait=Integer.decode(args[1]),out=Integer.decode(args[2]),timer=0x04000100;
        for(String line:Files.readAllLines(Paths.get(args[0]))){
            String[] fields=line.split(" ");
            int k=Integer.parseUnsignedInt(fields[0],16),flags=Integer.parseInt(fields[1]);
            Game g=new Game(new byte[0]);
            g.probeBranchFetchBoundary=args.length==4&&args[3].equals("boundary-refill");
            g.R[15]=k&~1;g.CPSR=0xdf|((k&1)<<5)|(flags<<28);
            g.R[0]=out;g.R[1]=timer;g.R[3]=0x1234;g.R[4]=0;
            g.wh(0x04000204,wait);g.wh(timer,0x4000);g.wh(timer+2,0x80);
            final int width=(k&1)==0?4:2;
            final int suffixExtra=fields.length>4?Integer.parseInt(fields[4]):0;
            final int terminal=k+(12+Integer.parseInt(fields[2])+Integer.parseInt(fields[3])+suffixExtra)*width;
            // Read before the terminal self-loop, as the stock stepper does.
            // The observer never changes guest state or the measured interval.
            g.blockObserver=key->{if(key==terminal)throw new EndWitness();};
            try{
                g.stepLogicFrame(2048);
                throw new AssertionError("terminal not reached "+line);
            }catch(EndWitness done){}
            if(g.rh(out+4)!=0x1234)throw new AssertionError("incomplete "+line);
            System.out.printf("%d %d %d%n",g.rh(out),g.rh(out+2),g.R[4]);
        }
    }
}
