package com.gba2apk.game;
import java.nio.file.Files;
import java.nio.file.Paths;

final class ObserveOpaque {
    public static void main(String[] args)throws Exception{
        if(Program.NO_CARTRIDGE)throw new AssertionError("attached reference fixture only");
        byte[] fixture=Files.readAllBytes(Paths.get(args[0]));
        Game g=new Game(fixture);
        int key=Integer.parseInt(args[1],16)|1;
        int middle=0x9d1276a4, finalWord=0x127bf4a3;
        int[] count={0}, observed={0};
        g.blockObserver=at->{
            if(at!=key)return;
            if(g.R[2]==0x03000a68&&g.R[3]==4){ // before clobber in last iteration
                count[0]++;
                observed[0]=g.R[0];
            }
        };
        g.stepLogicFrame(700000);
        if(g.rw(0x02000404)!=0x41fea25e||g.rw(0x02000400)!=finalWord||
                count[0]!=1||observed[0]!=middle)
            throw new AssertionError("loop seam didn't reveal original intermediate R0");
        int source=Integer.parseInt(args[2],16)+4;
        Game frame=middleDispatch(fixture,key,source);
        frame.cycle=Game.FRAME-1;
        int serial=frame.serial;
        frame.stepLogicFrame(700000);
        if(frame.serial!=serial+1||frame.R[0]!=middle||frame.R[3]!=4||frame.R[15]!=(key&~1))
            throw new AssertionError("quiet frame seam failed");

        Game cancelled=middleDispatch(fixture,key,source);
        try{
            cancelled.stepLogicFrame(1);
            throw new AssertionError("fixture must hit its CPU block budget");
        }catch(IllegalStateException expected){
            if(!expected.getMessage().contains("límite de bloques"))throw expected;
        }
        if(cancelled.R[0]!=middle||cancelled.R[3]!=4||cancelled.R[15]!=(key&~1))
            throw new AssertionError("budget cut failed");
        System.out.println("PASS actual scheduler exposes intermediate R0 with observer, quiet frame cutoff and quiet budget cutoff");
    }
    private static Game middleDispatch(byte[] fixture,int key,int src){
        Game g=new Game(fixture);
        g.CPSR=0xbf; // ARM7 System / Thumb / IRQ masked
        g.R[15]=key&~1;
        g.R[1]=src;g.R[2]=0x03000a64;g.R[3]=8;g.R[4]=0x03000a6c;
        return g; // no observer, no debugger, no armed DMA
    }
}
