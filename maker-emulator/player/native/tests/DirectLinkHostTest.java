package com.gitsnup.mgbaandroid;

import java.util.ArrayDeque;
import java.util.HashMap;
import java.util.Map;

public final class DirectLinkHostTest {
    static native long open(String path);
    static native void close(long core);
    static native int read(long core,int address,int width);
    static native long cycles(long core);
    static native int frameSolo(long core,int keys,int[] pixels);
    static native int stateSave(long core);
    static native int stateLoad(long core);
    static native int saveSlot(long core,int slot);
    static native int loadSlot(long core,int slot);
    static native int cheat(long core,boolean on);
    static final int BASE=0x02000000;
    static final int LEN=240*160;
    static void check(boolean ok,String message){if(!ok)throw new AssertionError(message);}

    // A private, bounded in-memory ordered stream. Production Android sockets
    // are independently tested and must implement precisely this contract.
    private static final class Pipe implements DirectLinkOwner.Channel {
        final ArrayDeque<DirectLinkOwner.Packet> in=new ArrayDeque<>();
        final Map<Long,Integer> sent=new HashMap<>();
        Pipe other;
        boolean closed,dropAnswers;
        public boolean send(DirectLinkOwner.Packet p){
            if(closed || other.closed || !p.valid() || other.in.size()==32)return false;
            sent.merge(p.epoch*4+p.kind,1,Integer::sum);
            if(p.kind!=DirectLinkOwner.ANSWER || !dropAnswers)other.in.addLast(p);
            return true;
        }
        public DirectLinkOwner.Packet poll(){return in.pollFirst();}
        public boolean isClosed(){return closed||other.closed;}
        public void close(){closed=true; in.clear();}
        int sends(long epoch,int kind){return sent.getOrDefault(epoch*4+kind,0);}
    }
    private static int word(long core,int idx){return read(core,BASE+idx*4,4);}
    private static void run(String[] paths,boolean drop) {
        long[] c={open(paths[0]),open(paths[1])};
        check(c[0]!=0 && c[1]!=0,"open");
        Pipe[] wire={new Pipe(),new Pipe()};
        wire[0].other=wire[1]; wire[1].other=wire[0];
        wire[1].dropAnswers=drop;
        DirectLinkOwner[] owners={new DirectLinkOwner(),new DirectLinkOwner()};
        int[][] pixels={new int[LEN],new int[LEN]};
        int[] frameCount={0,0}; int waits=0;
        try {
            for(int i=0;i<2;i++){
                wire[0].closed=wire[1].closed=false;
                check(cheat(c[i],true)==0,"enable synthetic cheat before Link");
                check(!owners[i].start(c[i],i,wire[i]),"active cheat must refuse Link");
                check(owners[i].status().contains("trucos"),owners[i].status());
                check(cheat(c[i],false)==0,"remove cheat");
            }
            wire[0].closed=wire[1].closed=false; // fresh synthetic channel pair
            for(int i=0;i<2;i++){
                check(owners[i].start(c[i],i,wire[i]),owners[i].status());
                check(stateSave(c[i])==5 && stateLoad(c[i])==5,"active Link locks states");
                check(cheat(c[i],true)==-2,"active Link locks cheat installation");
                check(frameSolo(c[i],0,pixels[i])==-1,"active Link requires sliced path");
            }
            int start=0,finished=0;
            for(int tick=0;tick<12000;tick++){
                for(int i=0;i<2;i++){
                    if(i==(start&1)){
                        start++;
                        int rc=owners[i].render(c[i],0,pixels[i],tick);
                        if(rc>=0)frameCount[i]++;
                        if(rc==DirectLinkOwner.PENDING)waits++;
                        if(rc==DirectLinkOwner.SOLO && !drop)
                            throw new AssertionError("unexpected detach "+i+" "+owners[i].status());
                    }
                }
                if(drop && !owners[0].running()) {
                    check(owners[0].status().contains("no respondió"),owners[0].status());
                    check(frameSolo(c[0],0,pixels[0])>=0,"solo continues after timeout");
                    check(stateSave(c[0])==0,"state lock released on timeout");
                    check(word(c[0],2)==0,"initiator must not commit an unanswered transfer");
                    check(wire[0].sends(1,DirectLinkOwner.OFFER)==1,"no duplicate offers during wait");
                    return;
                }
                finished=word(c[0],7)&word(c[1],7);
                if(finished!=0)break;
                for(int i=0;i<2;i++)if(!drop && word(c[i],4)!=0)
                    throw new AssertionError("guest "+i+" stage="+word(c[i],3)+" error="+word(c[i],4)+
                        " count="+word(c[i],2)+" peer="+word(c[i^1],2)+" ready="+owners[i].status()+" other="+owners[i^1].status());
            }
            check(!drop && finished!=0 && waits>0,"two native games must finish; waits="+waits);
            for(int i=0;i<2;i++) {
                check(word(c[i],1)==1 && word(c[i],2)==8 && word(c[i],6)==255,"two guest rounds without reboot");
                check(frameCount[i]>=15 && read(c[i],0x0e000008,1)==(i==0?0x62:0xae),"frames and independent local SRAM");
                int kind=i==0?DirectLinkOwner.OFFER:DirectLinkOwner.ANSWER;
                check(wire[i].sends(1,kind)==4 && wire[i].sends(2,kind)==4,"no extra serial transfer");
                owners[i].stop();
                int frame=frameSolo(c[i],0,pixels[i]);
                check(frame>=0,"standalone frame after unlink, role="+i+" result="+frame);
                int saved=stateSave(c[i]);
                check(saved==0,"standalone state save after unlink, role="+i+" result="+saved);
            }
        } finally {
            for(int i=0;i<2;i++){owners[i].stop();close(c[i]);}
        }
    }
    public static void main(String[] args){
        System.load(args[0]);
        run(new String[]{args[1],args[2]},false);
        System.out.println("PASS JNI: two Direct cores, two rounds and egress restricted to typed serial offers/answers, video frames and private SRAM");
        run(new String[]{args[3],args[4]},true);
        System.out.println("PASS JNI: a lost answer times out, releases Link lock and returns to local frame/save production");
    }
}
