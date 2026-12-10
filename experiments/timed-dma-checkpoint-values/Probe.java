package com.gba2apk.game;
import java.util.ArrayList;
import java.util.List;

public final class Probe {
    static final class Bus implements TimedDma.Bus {
        final List<String> events=new ArrayList<>();
        int source=0x1122;
        public int readCycles(int id,int addr,int width,boolean seq){return 1;}
        public int writeCycles(int id,int addr,int width,boolean seq){return 1;}
        public int read(int id,int addr,int width,long tick){
            events.add("r"+id+"@"+tick);return source;
        }
        public void write(int id,int addr,int width,int val,long tick){
            events.add("w"+id+":"+val+"@"+tick);
        }
        public void complete(int id,int src,int dst,long tick){
            events.add("f"+id+"@"+tick);
        }
    }
    static void expect(boolean yes,String label){if(!yes)throw new AssertionError(label);}
    static boolean localCandidate(int phase,int selected,long clock,long deadline,
                                  int remaining,int count,boolean started,int width,int data){
        if(clock<0||phase<0||phase>3)return false;
        if(phase==0)return selected==-1&&deadline==TimedDma.NEVER;
        return selected>=0&&selected<4&&deadline>=clock&&deadline<TimedDma.NEVER
            &&started&&count>=1&&count<=65536&&remaining<=count
            &&(phase==3?remaining==0:remaining>0)&&(width==2||width==4)
            &&(phase!=2||width!=2||(data&0xffff0000)==0);
    }
    static void phase(int cutoff,String first){
        TimedDma a=new TimedDma();Bus live=new Bus();
        a.request(3,0,new TimedDma.Transfer(0x03001000,0x03002000,2,1,2,2,false));
        a.request(0,2,new TimedDma.Transfer(0x03001100,0x03002100,2,1,2,2,false));
        a.before(cutoff,live);
        expect(a.nextDeadline()==cutoff,"exclusive equal-cycle event");
        TimedDma copy=a.copy();Bus restored=new Bus();
        live.events.clear();
        live.source=restored.source=0x3344;
        a.through(20,live);copy.through(20,restored);
        expect(live.events.equals(restored.events),"lossless ordered replay at "+cutoff);
        expect(first.equals(restored.events.get(0)),"first restored event not duplicated: "+restored.events);
        expect(restored.events.get(restored.events.size()-1).startsWith("f0"),"priority does not preempt selected read/write");
    }
    public static void main(String[] args){
        phase(4,"r3@4");
        phase(5,"w3:4386@5");
        phase(6,"f3@6");
        expect(localCandidate(2,3,5,5,1,1,true,2,0x1122),"valid equal clock");
        expect(!localCandidate(2,4,5,5,1,1,true,2,0x1122),"bad channel");
        expect(!localCandidate(2,3,5,4,1,1,true,2,0x1122),"past deadline");
        expect(!localCandidate(2,3,5,5,1,1,true,2,0x10000),"bad read latch width");
        expect(!localCandidate(3,3,5,5,1,1,true,2,0x1122),"bad finish remaining");
        expect(!localCandidate(1,3,5,5,1,1,false,2,0),"bad selection not started");
        expect(!localCandidate(0,-1,5,5,0,0,false,0,0),"idle deadline");
        System.out.println("PASS TimedDma.copy at READ, WRITE, FINISH ties; six malformed value cases rejected");
    }
}
