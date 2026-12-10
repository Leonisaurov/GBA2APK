package com.gba2apk.game;

import java.util.Arrays;

/**
 * Two-player GBA SIO multiplayer register state, independent of the wire.
 * Own on the game thread. A session supplies readiness, orders rounds and
 * schedules completions; this class does not set any link-clock timings.
 */
final class MultiplayerSerial {
    static final int MODE=0x2000, IRQ=0x4000, BUSY=0x0080, ERROR=0x0040, READY=0x0008, CHILD=0x0004;
    private static final int MODE_MASK=0x3000, WRITABLE=0x7f03;
    private final boolean child;
    private final int[] received={0xffff,0xffff,0xffff,0xffff};
    private int control,rcnt,send,latchedSend;
    private long retired,active,sessionEpoch,modeExitEpoch;
    private boolean peerReady,error,idKnown,interrupt;
    MultiplayerSerial(boolean child){this.child=child;}
    boolean isChild(){return child;}
    // Round numbers are scoped to a fresh stream, not the lifetime of Game.
    long openSession(){
        setPeerReady(false);
        retired=0;
        return ++sessionEpoch;
    }
    boolean ownsSession(long epoch){return sessionEpoch==epoch;}
    long modeExitEpoch(){return modeExitEpoch;}
    boolean enabled(){return (control&MODE_MASK)==MODE&&(rcnt&0x8000)==0;}
    boolean busy(){return active!=0;}
    boolean ready(){return enabled()&&peerReady;}
    int baudIndex(){return control&3;}
    int controlConfiguration(){return control;}
    int readControl(){
        if(!enabled())return control;
        return control|(child?CHILD:0)|(ready()?READY:0)|(busy()?BUSY:0)|
            (error?ERROR:0)|(idKnown&&child?0x10:0);
    }
    // The return value is a parent request, not a completed or started round.
    boolean writeControl(int value){
        boolean wasEnabled=enabled();
        control=value&WRITABLE;
        if(!enabled())leaveMode(wasEnabled);
        return !child&&ready()&&!busy()&&(value&BUSY)!=0;
    }
    void writeRcnt(int value){
        boolean wasEnabled=enabled();
        rcnt=value&0xffff;
        if(!enabled())leaveMode(wasEnabled);
    }
    void setPeerReady(boolean ready){
        peerReady=ready;
        if(!ready&&busy())abort(active);
    }
    void writeSend(int value){send=value&0xffff;}
    int readSend(){return send;}
    int readReceive(int slot){return received[slot];}
    void writeReceive(int slot,int value){received[slot]=value&0xffff;}
    // Both ports latch their send word exactly once, when their session starts
    // a round. The caller holds the round until the bus/network can complete it.
    int begin(long sequence){
        if(!ready()||busy()||sequence<=retired||sequence<=0)return -1;
        active=sequence;error=false;latchedSend=send;Arrays.fill(received,0xffff);
        return latchedSend;
    }
    boolean complete(long sequence,int parentWord,int childWord){
        if(!busy()||active!=sequence||(parentWord&~0xffff)!=0||(childWord&~0xffff)!=0||
           (child?childWord:parentWord)!=latchedSend)return false;
        received[0]=parentWord;received[1]=childWord;received[2]=received[3]=0xffff;idKnown=true;retire();
        return true;
    }
    boolean abort(long sequence){
        if(!busy()||active!=sequence)return false;
        error=true;retire();
        return true;
    }
    boolean takeInterrupt(){
        final boolean value=interrupt;interrupt=false;return value;
    }
    private void retire(){
        retired=active;active=0;
        if((control&IRQ)!=0)interrupt=true;
    }
    private void leaveMode(boolean wasEnabled){
        if(wasEnabled)modeExitEpoch++;
        peerReady=false;
        if(busy()){retired=active;active=0;}
        error=false;idKnown=false;
        // The request is latched by the hardware IRQ controller, not cleared here.
    }
}
