package com.gba2apk.game;

import java.util.ArrayList;
import java.util.Arrays;

public final class VisibleAffineCpuProbe {
    private static final int X2=0x04000028,Y2=0x0400002c,X3=0x04000038,Y3=0x0400003c,LINE=1232;
    private static final class Trace extends ArrayList<int[]> implements VisibleAffineTimeline.Capture {
        public void line(long frame,int row,int x2,int y2,int x3,int y3){
            add(new int[]{(int)frame,row,x2,y2,x3,y3});
        }
        void expect(int index,int... row){
            if(!Arrays.equals(row,get(index)))throw new AssertionError(
                "capture "+index+": "+Arrays.toString(get(index))+" vs "+Arrays.toString(row));
        }
    }
    private static VisibleAffineTimeline timeline(VisibleAffineTimeline.Tie tie){
        return new VisibleAffineTimeline(LINE,3,5,tie);
    }
    private static void splitCpuStore(VisibleAffineTimeline.Tie tie,int atHigh){
        VisibleAffineTimeline m=timeline(tie);
        Trace rows=new Trace();
        m.queueWord(2,3,Y2,0x0fff1111);
        m.queueHalf(4,X3,123);
        m.queueWord(LINE-2,atHigh,Y2,0x01230234);
        m.advanceThrough(LINE,rows);
        boolean highSeen=atHigh<LINE||atHigh==LINE&&tie==VisibleAffineTimeline.Tie.WRITE_FIRST;
        rows.expect(0,0,0,0,0,0,0);
        rows.expect(1,0,1,0,highSeen?0x01230234:0xffff0234,123,0);
        m.advanceThrough(2L*LINE,rows);
        rows.expect(2,0,2,0,0x01230234,123,0);
        rows.expect(1,0,1,0,highSeen?0x01230234:0xffff0234,123,0);
    }
    private static void steppingAndFrame(){
        VisibleAffineTimeline m=timeline(VisibleAffineTimeline.Tie.LINE_FIRST);
        Trace rows=new Trace();
        m.verticalSteps(2,3,-4);m.verticalSteps(3,1,1);
        m.queueWord(0,0,X2,100);
        m.queueWord(0,0,Y2,230);
        m.queueWord(0,0,Y3,77);
        m.queueHalf(LINE,X2,440); // line-first tie still observes 100 before replacing only X.
        m.queueHalf(3L*LINE+2,Y3,323); // VBlank writes must not generate a visible sample.
        m.queueHalf(4L*LINE+2,Y3,324);
        m.advanceThrough(5L*LINE,rows);
        rows.expect(0,0,0,0,0,0,0);
        rows.expect(1,0,1,100,230,1,77);
        rows.expect(2,0,2,440,226,2,78);
        rows.expect(3,1,0,440,230,0,324);
        if(rows.size()!=4)throw new AssertionError("VBlank sampled");
    }
    private static void rejectionAndPartitioning(){
        VisibleAffineTimeline a=timeline(VisibleAffineTimeline.Tie.WRITE_FIRST);
        VisibleAffineTimeline b=timeline(VisibleAffineTimeline.Tie.WRITE_FIRST);
        Trace rows=new Trace(),other=new Trace();
        for(VisibleAffineTimeline m:new VisibleAffineTimeline[]{a,b}){
            m.queueWord(0,0,X2,0x01232345);
            m.advanceThrough(1,m==a?rows:other);
            rejected(()->m.queueHalf(1,Y2,90));
            rejected(()->m.queueHalf(2,Y2+4,90)); // matrix, not origin
            rejected(()->m.queueWord(2,3,Y3+2,0x67894567));
            rejected(()->m.queueWord(3,2,X3,0x67894567));
            rejected(()->m.queueWord(4,Long.MAX_VALUE,X3,0x67894567)); // first half valid
            m.queueHalf(4,Y3,0x5555);m.queueHalf(4,Y3,0x0123);
        }
        a.advanceThrough(6L*LINE,rows);
        for(long t:new long[]{2,4,800,LINE,3L*LINE,6L*LINE})b.advanceThrough(t,other);
        if(rows.size()!=other.size())throw new AssertionError("partition changed sample count");
        for(int i=0;i<rows.size();i++)rows.expect(i,other.get(i));
        rows.expect(1,0,1,0x01232345,0,0,0x0123);
    }
    private static void listenerCannotReplay(){
        VisibleAffineTimeline m=timeline(VisibleAffineTimeline.Tie.LINE_FIRST);
        m.queueHalf(0,X2,245);
        RuntimeException stop=new RuntimeException("stop after capture");
        try{
            m.advanceThrough(0,(f,row,x2,y2,x3,y3)->{throw stop;});
            throw new AssertionError("observer failure swallowed");
        }catch(RuntimeException expected){if(expected!=stop)throw expected;}
        Trace trace=new Trace();m.advanceThrough(LINE,trace);
        trace.expect(0,0,1,245,0,0,0);
        if(trace.size()!=1)throw new AssertionError("old edge was replayed");
    }
    private static void rejected(Runnable bad){
        try{bad.run();}catch(IllegalArgumentException expected){return;}
        throw new AssertionError("invalid CPU commit accepted");
    }
    public static void main(String[] args){
        for(VisibleAffineTimeline.Tie tie:VisibleAffineTimeline.Tie.values())
            for(int t:new int[]{LINE-1,LINE,LINE+1})splitCpuStore(tie,t);
        steppingAndFrame();rejectionAndPartitioning();listenerCannotReplay();
        System.out.println("PASS CPU affine timeline: split word across scanline, both ties, axis carry, VBlank reload, and atomic admission");
    }
}
