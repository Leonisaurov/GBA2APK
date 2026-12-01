package com.gba2apk.game;

/** Game-thread protocol; no socket access, waiting or hardware timing here. */
final class MultiplayerSession {
    interface Mailbox {
        boolean isOpen();
        boolean offer(byte[] message);
        byte[] poll();
    }
    private static final int VERSION=1, HELLO=1, REQUEST=2, REPLY=3, COMMIT=4;
    private static final int PARENT=0, CHILD=1, LENGTH=10, MAX_PER_PUMP=16;
    private final MultiplayerSerial serial;
    private final Mailbox wire;
    private final boolean child;
    private final long epoch;
    private boolean live=true, helloSent, peerHello;
    private int next=1, active, parentWord, childWord;

    MultiplayerSession(MultiplayerSerial serial, boolean child, Mailbox wire) {
        if(serial.isChild()!=child)throw new IllegalArgumentException("link role");
        this.serial=serial;this.child=child;this.wire=wire;
        epoch=serial.openSession();
    }

    boolean isLive(){return live&&serial.ownsSession(epoch);}

    void disconnect(){
        if(!live)return;
        live=false;active=0;if(serial.ownsSession(epoch))serial.setPeerReady(false);
    }

    /** Called after a GBA parent start request. A request before readiness is ignored. */
    boolean startRound(){
        if(child||!isLive()||!peerHello||active!=0||!serial.ready())return false;
        if(!wire.isOpen()||next<=0){disconnect();return false;}
        int word=serial.begin(next);
        if(word<0)return false;
        active=next;parentWord=word;
        return queue(REQUEST,active,parentWord);
    }

    /** Bounded polling on the owner thread. Caller tears down the mailbox off-thread on failure. */
    void pump(){
        if(!isLive())return;
        if(!wire.isOpen()||helloSent&&!serial.enabled()||active!=0&&!serial.busy()){disconnect();return;}
        // Advertise readiness once the local game has actually selected multiplayer mode.
        if(!helloSent&&serial.enabled()){
            if(!queue(HELLO,0,0))return;
            helloSent=true;
            if(peerHello)serial.setPeerReady(true);
        }
        for(int n=0;n<MAX_PER_PUMP&&live;n++){
            byte[] frame=wire.poll();
            if(frame==null)break;
            if(!handle(frame))disconnect();
        }
    }

    private boolean handle(byte[] f){
        if(f.length!=LENGTH||u(f[0])!=VERSION||u(f[2])!=(child?PARENT:CHILD)||f[3]!=0)return false;
        int kind=u(f[1]), round=u(f[4])<<24|u(f[5])<<16|u(f[6])<<8|u(f[7]);
        int word=u(f[8])<<8|u(f[9]);
        if(kind==HELLO){
            if(peerHello||round!=0||word!=0)return false;
            peerHello=true;
            if(helloSent)serial.setPeerReady(true);
            return true;
        }
        if(!peerHello||!helloSent||!serial.ready()||round<=0||round!=next)return false;
        if(child&&kind==REQUEST&&active==0){
            int outgoing=serial.begin(round);
            if(outgoing<0)return false;
            active=round;parentWord=word;childWord=outgoing;
            return queue(REPLY,round,childWord);
        }
        if(!child&&kind==REPLY&&active==round){
            childWord=word;
            // Put the commit after REQUEST on the same ordered stream. The child
            // validates the echo before retiring. A disconnect cannot undo a
            // round already retired; caller must not resume a broken session.
            return queue(COMMIT,round,childWord)&&retire();
        }
        return child&&kind==COMMIT&&active==round&&word==childWord&&retire();
    }

    private boolean retire(){
        if(!serial.complete(active,parentWord,childWord))return false;
        active=0;next++;
        return true;
    }

    private boolean queue(int kind,int round,int word){
        byte[] frame={(byte)VERSION,(byte)kind,(byte)(child?CHILD:PARENT),0,
            (byte)(round>>>24),(byte)(round>>>16),(byte)(round>>>8),(byte)round,(byte)(word>>>8),(byte)word};
        if(wire.offer(frame))return true;
        disconnect();
        return false;
    }

    private static int u(byte b){return b&255;}
}
