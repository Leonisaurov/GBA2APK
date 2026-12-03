package com.gba2apk.game;

public final class CpuSetFrontierProbe {
    private static void check(boolean ok,String why){if(!ok)throw new AssertionError(why);}
    public static void main(String[] args){
        boolean taken=args[0].equals("true");
        check(Program.NO_CARTRIDGE,"requires zero cartridge");
        Game g=new Game(new byte[0]);
        final int source=0x02000000,dest=0x02000100;
        final int[] data={0xaa,0xbb,0xcc,0xdd};
        final int[] n={0};
        g.wordObserver=(read,at,value)->{
            if(read&&at>=source&&at<source+16 || !read&&at>=dest&&at<dest+16){
                int i=n[0]>>1;
                check(i<4&&read==(n[0]%2==0)&&at==(read?source:dest)+4*i&&value==data[i],
                    "original read/write pair out of order or wrong value");
                n[0]++;
            }
        };
        g.stepLogicFrame(300000);
        g.wordObserver=null;
        check(n[0]==(taken?8:0),"observer count "+n[0]);
        for(int i=0;i<4;i++)check(g.rw(dest+4*i)==(taken?data[i]:0),"destination word "+i);
        check(g.rw(dest+32)==99,"Thumb effect marker after ordinary continuation");
        System.out.println("PASS detached JVM "+(taken?"four original read/write pairs":"predicate false; no copy")+"; Thumb writes 99");
    }
}
