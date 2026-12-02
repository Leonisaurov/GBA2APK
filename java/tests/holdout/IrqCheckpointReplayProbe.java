package com.gba2apk.game;

import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.Arrays;

final class IrqCheckpointReplayProbe {
    private static final int WRAM=0x02000600;
    private static void require(boolean ok,String reason){if(!ok)throw new AssertionError(reason);}
    private static void state(Game g) {
        System.out.printf("frame=%d blocks=%d r15=%08x cpsr=%08x IE=%04x IF=%04x IME=%04x%n",
            g.frames(),g.blocks(),g.pc(),g.CPSR,g.rh(0x04000200),g.rh(0x04000202),g.rh(0x04000208));
        System.out.println("R="+Arrays.toString(g.R));
        for(int[] bank:new int[][]{g.sp,g.lr,g.spsr,g.fiq,g.nonFiq})
            System.out.println(Arrays.toString(bank));
        for(int off:new int[]{0,4,8,12,16,20,0x3c,0x40,0x44,0x48})
            System.out.printf("%08x ",g.rw(WRAM+off));
        System.out.println();
    }
    public static void main(String[] args)throws Exception {
        require(Program.NO_CARTRIDGE,"not detached");
        Game g=new Game(new byte[0]);
        Path slot=Paths.get(args[1]);
        boolean record=args[0].equals("record");
        int hold=Integer.parseInt(args[2],16), decision=Integer.parseInt(args[3],16);
        int saved=args[4].equals("1")?0x2000003f:0x6000003f;
        if(record)g.stepLogicFrame(700000);else Headless.checkpoint(g,slot,false);
        require(g.frames()==1 && g.pc()==hold && (g.CPSR&63)==0x12,"not blocked in ARM IRQ at frame boundary");
        require(g.rw(WRAM+16)==0x39 && g.rw(WRAM+20)==0 && g.rw(WRAM+4)==0,"IRQ body did not suspend before return");
        require(g.rh(0x04000202)==0 && g.rh(0x04000208)==0 && g.spsr[0x12]==saved,"IRQ pending state or SPSR");
        if(record)Headless.checkpoint(g,slot,true);
        state(g);
        int entry=g.blocks();
        int[] modes=new int[2], returns={0};
        boolean[] seen={false};
        g.blockObserver=key->{
            if(key==Game.IRQ_RETURN){
                require((g.CPSR&63)==0x12 && g.pc()==Game.IRQ_RETURN,"wrong return sentinel state");
                returns[0]++;
            } else if(returns[0]!=0&&!seen[0]){
                require(key==(decision|1) && g.pc()==decision && g.CPSR==saved && g.rh(0x04000202)==0,String.format("resume key=%08x pc=%08x cpsr=%08x expected=%08x",key,g.pc(),g.CPSR,decision));
                seen[0]=true;
            }
            modes[(g.CPSR&Game.CPSR_T)==0?0:1]++;
        };
        g.stepLogicFrame(700000);
        int result=args[4].equals("1")?0x28:0x7a;
        require(seen[0] && returns[0]==1 && g.frames()==2 && g.CPSR==saved,"exactly one completed return required");
        require(g.rw(WRAM+4)==result && g.rw(WRAM+20)==0x7c592ab1 && g.rh(0x04000202)==1,"wrong terminal branch/passive IRQ");
        require(modes[0]>0 && modes[1]>0 && g.blocks()-entry==modes[0]+modes[1],"wrong per-mode count");
        System.out.printf("returns=%d arm=%d thumb=%d resumed=%08x%n",returns[0],modes[0],modes[1],decision|1);
        state(g);
    }
}
