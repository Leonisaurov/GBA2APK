package com.gitsnup.mgbaandroid;

import java.io.IOException;
import java.nio.ByteBuffer;

/** Bounded authenticated quiet period; cannot supply a guest position or authority to send. */
final class DirectCoopKeyboardLease {
    static final int LEAD=0x48;
    private static final int START=1,RETURN=2;
    private static final long MAX=20_000,U32=0xffffffffL;
    private long grant,epoch,now=-1,until,local,remote,tx,rx,ownSeq,peerSeq,ownFloor,peerFloor;
    private boolean enabled,entered,quiet,rebuilding,failed;
    void configure(boolean negotiated,long currentGrant,long transportEpoch,long millis){
        if(failed)return;
        if(millis<0||millis<now||millis>Long.MAX_VALUE-MAX||
                (paused()&&(!negotiated||grant!=currentGrant||epoch!=transportEpoch))){
            failed=true;return;
        }
        now=millis;
        if(grant!=currentGrant||epoch!=transportEpoch){
            grant=currentGrant;epoch=transportEpoch;tx=rx=0;local=remote=0;until=0;entered=quiet=rebuilding=false;
            ownSeq=peerSeq=ownFloor=peerFloor=0;
        }
        enabled=negotiated&&grant>0&&grant<=U32&&epoch>0&&epoch<=U32;
        if(paused()&&now>=until)failed=true;
    }
    void scenes(long own,long peer){
        if(!enabled||failed)return;
        if(own<ownSeq||peer<peerSeq){failed=true;return;}
        ownSeq=own;peerSeq=peer;
        if(rebuilding&&own>ownFloor&&peer>peerFloor)rebuilding=false;
    }
    private byte[] frame(int op,long ticket){
        return ByteBuffer.allocate(16).put((byte)LEAD).put((byte)1).put((byte)op).put((byte)0)
            .putInt((int)grant).putInt((int)ticket).putInt((int)epoch).array();
    }
    private void beginQuiet(){
        if(!quiet){until=now+MAX;quiet=true;}
    }
    private void rebuild(){
        if(!paused()){
            until=0;quiet=false;rebuilding=true;
            ownFloor=ownSeq;peerFloor=peerSeq;
        }
    }
    void localStage(int stage,boolean provedOpening,boolean freshField,DirectCoopConsent.Send output)throws IOException{
        if(!enabled||failed)return;
        if(local==0){
            if(stage==4&&provedOpening&&ownSeq>0&&peerSeq>0&&!rebuilding&&tx<U32){
                beginQuiet();local=++tx;entered=false;output.send(frame(START,local));
            }
        }else if(stage==5)entered=true;
        // A fresh explicit return from the exact signed guest can arrive
        // without an intervening observed typing frame (rapid open/close).
        // Ordinary field and other exit states still require observed entry.
        else if(freshField&&(stage==6||entered&&(stage==0||stage==3||stage==7||stage==8))){
            long ticket=local;local=0;entered=false;
            output.send(frame(RETURN,ticket));rebuild();
        }
    }
    void receive(byte[] frame,boolean recentContact)throws IOException{
        if(!enabled||frame.length!=16)throw new IOException("unnegotiated keyboard lease");
        ByteBuffer b=ByteBuffer.wrap(frame);
        if(Byte.toUnsignedInt(b.get())!=LEAD||b.get()!=1)throw new IOException("keyboard version");
        int op=Byte.toUnsignedInt(b.get());
        if(b.get()!=0)throw new IOException("keyboard flags");
        long g=Integer.toUnsignedLong(b.getInt()),t=Integer.toUnsignedLong(b.getInt());
        long wireEpoch=Integer.toUnsignedLong(b.getInt());
        if(t==0||wireEpoch==0||(op!=START&&op!=RETURN))throw new IOException("keyboard fields");
        if(g!=grant||wireEpoch!=epoch||failed)return;
        if(op==START&&recentContact&&t>rx&&remote==0&&!rebuilding&&ownSeq>0&&peerSeq>0){
            beginQuiet();remote=t;rx=t;
        }else if(op==RETURN&&t==remote){
            remote=0;rebuild();
        }
    }
    boolean paused(){return local!=0||remote!=0;}
    boolean localPaused(){return local!=0;}
    boolean blocksVisualOrText(){return paused()||rebuilding;}
    boolean failed(){return failed;}
    void close(){failed=true;enabled=false;local=remote=0;}
}
