package com.gba2apk.game;

import java.nio.file.Files;
import java.nio.file.Paths;

final class ConditionalTimerRefillProbe {
    private static final class EndWitness extends RuntimeException {
        EndWitness(){super(null,null,false,false);}
    }
    public static void main(String[] args)throws Exception{
        if(!Program.NO_CARTRIDGE)throw new AssertionError("expected detached");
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
