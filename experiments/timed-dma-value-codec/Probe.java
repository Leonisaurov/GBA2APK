package com.gba2apk.game;
import java.util.ArrayList;
import java.util.List;

public final class Probe {
    static final class Bus implements TimedDma.Bus {
        final List<String> events=new ArrayList<>();
        int source=0x1122,irq,completed;
        public int readCycles(int id,int addr,int width,boolean seq){return 1;}
        public int writeCycles(int id,int addr,int width,boolean seq){return 1;}
        public int read(int id,int addr,int width,long tick){
            events.add("r"+id+"@"+tick);return source;
        }
        public void write(int id,int addr,int width,int val,long tick){
            events.add("w"+id+":"+val+"@"+tick);
        }
        public void complete(int id,int src,int dst,long tick){
            completed++;irq|=1<<(8+id);events.add("f"+id+"@"+tick);
        }
    }
    static void expect(boolean yes,String label){if(!yes)throw new AssertionError(label);}
    static void phase(int cutoff,String first)throws Exception{
        TimedDma a=new TimedDma();Bus live=new Bus();
        a.request(3,0,new TimedDma.Transfer(0x03001000,0x03002000,2,1,2,2,false));
        a.request(0,2,new TimedDma.Transfer(0x03001100,0x03002100,2,1,2,2,false));
        a.before(cutoff,live);
        expect(a.nextDeadline()==cutoff,"exclusive equal-cycle event");
        byte[] external=Codec.encode(a);
        TimedDma copy=Codec.decode(external);
        expect(copy!=a&&java.util.Arrays.equals(external,Codec.encode(copy)),"canonical value round trip");
        Bus restored=new Bus();
        for(int offset:new int[]{0,20,21,26,27}) {
            byte[] malformed=external.clone();malformed[offset]=(byte)0x7f;
            reject(malformed);
        }
        byte[] address=external.clone();address[29]=(byte)4;reject(address);
        byte[] pendingTime=external.clone();java.nio.ByteBuffer.wrap(pendingTime).putLong(12,cutoff-1);reject(pendingTime);
        reject(java.util.Arrays.copyOf(external,external.length-1));
        reject(java.util.Arrays.copyOf(external,external.length+1));
        live.events.clear();
        live.source=restored.source=0x3344;
        a.through(20,live);copy.through(20,restored);
        expect(live.events.equals(restored.events),"lossless ordered replay at "+cutoff);
        expect(live.irq==0x900&&live.irq==restored.irq&&live.completed==2&&restored.completed==2,"mock IF and exactly-once completion");
        expect(first.equals(restored.events.get(0)),"first restored event not duplicated: "+restored.events);
        expect(restored.events.get(restored.events.size()-1).startsWith("f0"),"priority does not preempt selected read/write");
    }
    static void reject(byte[] malformed)throws Exception{
        try{Codec.decode(malformed);throw new AssertionError("malformed state accepted");}
        catch(java.io.IOException expected){}
    }
    public static void main(String[] args)throws Exception{
        phase(4,"r3@4");
        phase(5,"w3:4386@5");
        phase(6,"f3@6");
        TimedDma idle=new TimedDma();
        expect(Codec.decode(Codec.encode(idle)).nextDeadline()==TimedDma.NEVER,"idle round trip");
        System.out.println("PASS scheduler value codec READ/WRITE/FINISH ordered replay with separate Bus and 27 malformed payloads");
    }
}
