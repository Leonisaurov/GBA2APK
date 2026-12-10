package com.gitsnup.mgbaandroid;

public final class FramePacerTest {
    private static void eq(long a,long b,String why){if(a!=b)throw new AssertionError(why+": "+a+" != "+b);}
    public static void main(String[] args){
        FramePacer clock=new FramePacer();
        final long offset=9_000;
        int checks=0;
        for(int half:new int[]{1,2,4,6,8,10}){
            clock.reset(offset,half);
            long deadline=offset;
            for(int frame=1;frame<=36_000;++frame){
                deadline=clock.advance(deadline);
                eq(deadline,offset+(561792000L*frame)/(16777216L*half),"rate "+half+" at frame "+frame);
                ++checks;
            }
            long afterStall=deadline+51;
            eq(clock.advance(afterStall),afterStall+561792000L/(16777216L*half),"stall at "+half);
            ++checks;
        }
        for (int bad:new int[]{-1,0,3,5,7,9,11,Integer.MAX_VALUE}){
            try{clock.reset(0,bad);throw new AssertionError("accepted "+bad);}
            catch(IllegalArgumentException expected){++checks;}
        }
        System.out.println("PASS "+checks+" exact frame deadline and rate checks");
    }
}
