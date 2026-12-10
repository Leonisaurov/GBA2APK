package com.gba2apk.game;
import java.util.Arrays;
class Probe {
    static final int KEY=0x03002fe0, BYTE=0x030030ee, RETURN=0x03004000;
    static void check(boolean b,String where,int[] got,int[] want){
        if(!b)throw new AssertionError(where+" got "+Arrays.toString(got)+" wanted "+Arrays.toString(want));
    }
    static int[] oracle(int[] a,int held,int delay,int rate) {
        int up=a[0],down=a[1],old=a[2],repeated=a[4],count=a[5];
        int pressed=held&~old, released=old&~held;
        repeated=(repeated|pressed)&~released;
        down=(down|pressed)&~released;
        up=(up|released)&~pressed;
        if(old!=held)count=delay;
        if(delay!=0) {
            count=(count-1)&255;
            if(count==0){count=rate;repeated|=held;}
        }
        return new int[]{up,down,held,old,repeated,count};
    }
    static int scan(Game g,int state){
        g.keys(state); g.CPSR=0x3f; g.R[13]=0x03007c00; g.R[14]=RETURN|1;
        g.R[15]=0x08007e78;
        int steps=0;
        do {
            if(++steps>3)throw new AssertionError("escaped routine");
            switch(g.R[15]) {
                case 0x08007e78: JavaBlock15.f42(g); break;
                case 0x08007ebc: JavaBlock15.f43(g); break;
                case 0x08007ed4: JavaBlock15.f44(g); break;
                default: throw new AssertionError("unlisted routine PC");
            }
        } while(g.R[15]!=RETURN);
        return steps;
    }
    static void run(int delay,int rate,int[] script,int[][] handpicked) {
        Game g=new Game(new byte[0]); g.wb(BYTE,delay);g.wb(BYTE+1,rate);g.wb(BYTE+2,0);
        int[] expected=new int[6];
        for(int i=0;i<script.length;i++){
            // Model consuming the software output after every scan, so
            // a release is not hidden by an earlier accumulated event.
            int steps=scan(g,script[i]);
            expected=oracle(expected,script[i],delay,rate);
            int[] actual={g.ldrh(KEY),g.ldrh(KEY+2),g.ldrh(KEY+4),g.ldrh(KEY+6),
                g.ldrh(KEY+8),g.rb(BYTE+2)};
            check(Arrays.equals(actual,expected),"tick "+i,actual,expected);
            int[] pair={actual[4],actual[5]};
            check(Arrays.equals(pair,handpicked[i]),"repeat/count "+i,pair,handpicked[i]);
            System.out.printf("delay=%d i=%d keys=%x repeat=%x count=%d blocks=%d%n",
                delay,i,script[i],actual[4],actual[5],steps);
            g.wh(KEY+8, (short)0); expected[4]=0;
        }
    }
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        run(2,3,new int[]{1,1,1,0,0,2,2},new int[][]{{1,1},{1,3},{0,2},{0,1},{0,3},{2,1},{2,3}});
        run(0,3,new int[]{1,1,0,1},new int[][]{{1,0},{0,0},{0,0},{1,0}});
        Game g=new Game(new byte[0]);
        g.wb(BYTE,2);g.wb(BYTE+1,3);g.wb(BYTE+2,8);
        g.wh(KEY+4,(short)3);g.wh(KEY+8,(short)3);
        scan(g,1);
        int[] got={g.ldrh(KEY+8),g.rb(BYTE+2)};
        int[] want={1,1};
        check(Arrays.equals(got,want),"partial release before repeat",got,want);
        System.out.println("PASS partial release clears bit 1, retains still-held bit 0");
    }
}
