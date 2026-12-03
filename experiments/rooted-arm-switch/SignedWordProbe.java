package com.gba2apk.game;
public final class SignedWordProbe {
    static final int PC=0x080000f4,BASE=0x080000fc,WORD=BASE+16;
    static final class Stop extends RuntimeException {}
    static void check(boolean b){if(!b)throw new AssertionError();}
    static int color(int a){return (a&31)<<19|((a>>>5)&31)<<11|((a>>>10)&31)<<3;}
    public static void main(String[] args){
        check(Program.NO_CARTRIDGE);
        for(int mode=0;mode<3;mode++){
            Game g=new Game(new byte[0]);
            final int m=mode;
            if(m==1)g.beginPaletteCopy(WORD,0x08100000,new int[]{color(0x30)});
            final int[] reads={0};
            g.wordObserver=(read,address,value)->{
                if(!read||address!=WORD)return;
                check(g.R[15]==PC+8&&g.R[0]==4&&g.R[2]==BASE);
                check(value==(m==1?0x30:0x28));
                reads[0]++;
                if(m==2)throw new Stop();
            };
            try{g.stepLogicFrame(300000);check(m!=2);}
            catch(Stop e){check(m==2&&g.R[0]==4&&g.R[15]==PC+8);}
            check(reads[0]==1);
            g.wordObserver=null;
            check(g.rw(0x02000000)==(m==0?77:m==1?37:0));
            check(g.rw(0x02000200)==(m==2?0:0x1928af34));
        }
        System.out.println("PASS detached word observer, scoped changed target, exception-before-assignment");
    }
}
