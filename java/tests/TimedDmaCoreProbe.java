package com.gba2apk.game;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

public final class TimedDmaCoreProbe {
    private static final int SRC=0x03006000,BGX=0x04000028;
    static final class Bus implements TimedDma.Bus {
        final Map<Integer,Integer> mem=new HashMap<>();
        final List<String> events=new ArrayList<>();
        final boolean waitStates;
        Bus(){this(false);}
        Bus(boolean waitStates){this.waitStates=waitStates;}
        int value(int a){return mem.getOrDefault(a,0);}
        public int readCycles(int id,int a,int w,boolean seq){
            events.add("rc"+id+(seq?"S":"N"));
            return waitStates?(seq?2:4):1;
        }
        public int writeCycles(int id,int a,int w,boolean seq){return waitStates?2:1;}
        public int read(int id,int a,int w,long at){events.add("r"+id+"@"+at);return value(a);}
        public void write(int id,int a,int w,int v,long at){events.add("w"+id+"@"+at);mem.put(a,v);}
        public void complete(int id,int src,int dst,long at){events.add("c"+id+"@"+at);events.add(src+":"+dst);}
    }
    private static void check(boolean ok,String label){if(!ok)throw new AssertionError(label);}
    private static void scanline(int count,int latched){
        TimedDma d=new TimedDma();Bus b=new Bus();
        for(int i=0;i<count;i++)b.mem.put(SRC+i*2,(i+1)<<8);
        d.before(1006,b);
        check(d.request(0,1006,new TimedDma.Transfer(SRC,BGX,2,count,2,0,false)),"idle trigger");
        check(!d.request(0,1006,new TimedDma.Transfer(SRC,BGX,2,count,2,0,false)),"duplicate queued trigger");
        check(d.nextDeadline()==1008&&!d.busBusy(),"DMA activation latency");
        d.before(1011,b);
        check(b.value(BGX)==0&&d.busBusy(),"same-cycle external event can observe old value");
        d.through(1011,b);
        check(b.value(BGX)==256,"first completed beat");
        d.before(1232,b);
        check((b.value(BGX)>>>8)==latched,"affine latch expected "+latched);
        check(d.busBusy()==(count==240),"transfer pending only for longer case");
        long end=1011+2L*(count-1);
        if(count==240){
            d.through(end,b);check(d.busBusy()&&b.value(BGX)==(count<<8),"last beat with pending completion");
            d.through(end+1,b);check(!d.busBusy(),"completion boundary");
        }
        check(b.events.contains("c0@"+(end+1))&&b.events.contains((SRC+2*count)+":"+BGX),"completion cursors");
        check(!d.queued(0)&&d.nextDeadline()==TimedDma.NEVER,"no stale DMA job");
        System.out.printf("PASS %d halfwords: line-start sample %d, last beat %d, completion %d%n",count,latched,end,end+1);
    }
    private static void precedence(){
        TimedDma d=new TimedDma();Bus b=new Bus();
        d.request(3,10,new TimedDma.Transfer(SRC,0x02005000,2,2,2,2,false));
        d.request(0,11,new TimedDma.Transfer(SRC+8,0x02006000,2,1,0,0,false));
        d.request(2,9,new TimedDma.Transfer(SRC+12,0x02007000,2,1,0,0,false));
        check(d.cancelBeforeStart(2),"cancel startup");
        d.through(16,b);check(!d.cancelBeforeStart(0),"running cancel is a controller policy");
        d.through(25,b);
        List<String> writes=new ArrayList<>();
        for(String e:b.events)if(e.startsWith("w"))writes.add(e);
        check(writes.equals(Arrays.asList("w3@15","w0@18","w3@21")),"beat boundary priority "+writes);
        check(!b.events.contains("rc3S"),"preempted channel restarts bus as non-sequential");
        System.out.println("PASS lower channel wins after an in-flight beat; cancellation before start");
    }
    private static void snapshot(){
        TimedDma d=new TimedDma();Bus b=new Bus(true);
        int dst=0x06001000;
        b.mem.put(SRC,0x8899aabb);b.mem.put(SRC-4,0x12345678);
        d.request(1,0,new TimedDma.Transfer(SRC+2,dst+1,4,2,-4,4,true));
        d.through(7,b);check(d.busBusy()&&d.nextDeadline()==9,"read latched but destination not yet visible");
        TimedDma frozen=d.copy();Bus b2=new Bus(true);b2.mem.putAll(b.mem);
        b.mem.put(SRC,0);b2.mem.put(SRC,0);
        d.through(20,b);frozen.through(20,b2);
        check(b2.mem.equals(b.mem)&&b2.value(dst)==0x8899aabb&&b2.value(dst+4)==0x12345678,"snapshot captured word");
        check(b2.events.contains((SRC-8)+":"+dst),"decrement and destination reload");
        check(b2.events.contains("rc1S"),"sequential cost after first beat");
        System.out.println("PASS snapshot mid-beat, variable bus timing, word alignment, decrement and reload");
    }
    public static void main(String[] args){
        scanline(4,4);scanline(240,111);precedence();snapshot();
        try{new TimedDma.Transfer(0,0,3,1,0,0,false);throw new AssertionError("invalid DMA width");}
        catch(IllegalArgumentException expected){}
    }
}
