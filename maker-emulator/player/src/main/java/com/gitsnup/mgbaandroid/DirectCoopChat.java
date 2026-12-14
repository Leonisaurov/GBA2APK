package com.gitsnup.mgbaandroid;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.io.IOException;
import java.util.ArrayDeque;

/** Owner-thread only. Explicit gestures and authenticated ordered delivery are required. No local persistence. */
final class DirectCoopChat {
    static final int MAX_TEXT=80, HEADER=22, MAX_FRAME=HEADER+MAX_TEXT;
    private static final long U32=0xffffffffL;
    private static final int BACKLOG=8;
    private final Thread owner=Thread.currentThread();
    private final ArrayDeque<Receipt> inbox=new ArrayDeque<>();
    static final class Receipt {
        final String text;
        // Local owner monotonic clock at validated intake, never from the peer.
        final long receivedAt;
        private final DirectCoopChat origin;
        private final long version;
        private Receipt(String text,long receivedAt,DirectCoopChat origin,long version){
            this.text=text;this.receivedAt=receivedAt;this.origin=origin;this.version=version;
        }
        // The UI can check the owner-published fence without reading core state.
        boolean canPresent(){return origin.version==version;}
    }
    private long grant,tx,rx,ownPresence,peerPresence,firstOwn,firstPeer,entryAfter;
    private volatile long version;
    private int map;
    private boolean ready,closed;
    interface Send { void send(byte[] wire)throws IOException; }
    static final class Scope {
        private final DirectCoopChat origin;
        private final long version;
        private Scope(DirectCoopChat origin,long version){this.origin=origin;this.version=version;}
    }
    private void check(){if(Thread.currentThread()!=owner)throw new IllegalStateException("not owner");}
    private static boolean uint(long a){return a>0&&a<=U32;}
    /**
     * Call before handling every chat packet and local gesture, with actual current/usable
     * map state. Presence sequences must come exclusively from the existing agreed
     * protocol; firstOwn/firstPeer are new on every observed map entry. Presence and chat
     * must maintain ordering on the same authenticated stream.
     */
    void context(long newGrant,int localMap,int peerMap,long ownSeq,long peerSeq,boolean enabled){
        check();
        if(closed)return;
        boolean changed=grant!=newGrant;
        if(changed){grant=newGrant;tx=rx=0;entryAfter=0;}
        else if(!enabled||localMap!=map||localMap!=peerMap)entryAfter=Math.max(entryAfter,ownPresence);
        boolean newReady=enabled&&uint(newGrant)&&localMap==peerMap&&localMap>=0&&localMap<=65535
                &&uint(ownSeq)&&uint(peerSeq)&&ownSeq>entryAfter;
        if(!newReady||!ready||map!=localMap||ownSeq<ownPresence||peerSeq<peerPresence||changed){
            inbox.clear();version++;
            firstOwn=ownSeq; firstPeer=peerSeq;
        }
        ready=newReady;map=localMap;ownPresence=ownSeq;peerPresence=peerSeq;
    }
    boolean hasOpenScope(){check();return ready&&!closed;}
    Scope gestureScope(){check();return ready&&!closed?new Scope(this,version):null;}
    boolean sendExplicit(Scope scope,String text,Send send)throws IOException{
        check();
        if(closed||!ready||scope==null||scope.origin!=this||scope.version!=version||tx==U32)return false;
        byte[] payload=plain(text);
        if(payload==null)return false;
        byte[] wire=ByteBuffer.allocate(HEADER+payload.length).putInt(0x47424301)
                .putInt((int)grant).putShort((short)map).putInt((int)++tx)
                .putInt((int)ownPresence).putInt((int)peerPresence).put(payload).array();
        send.send(wire);return true;
    }
    boolean receive(byte[] wire,long now){
        check();
        if(closed||!ready||now<0||wire==null||wire.length<=HEADER||wire.length>MAX_FRAME)return false;
        ByteBuffer b=ByteBuffer.wrap(wire);
        if(b.getInt()!=0x47424301||Integer.toUnsignedLong(b.getInt())!=grant
                ||Short.toUnsignedInt(b.getShort())!=map)return false;
        long seq=Integer.toUnsignedLong(b.getInt()), from=Integer.toUnsignedLong(b.getInt()), to=Integer.toUnsignedLong(b.getInt());
        if(seq<=rx||from<firstPeer||from!=peerPresence||to<firstOwn||to>ownPresence)return false;
        int start=b.position();
        for(int i=start;i<wire.length;i++)if(!printable(wire[i]))return false;
        if(wire[start]==' '||wire[wire.length-1]==' ')return false;
        rx=seq;
        if(inbox.size()==BACKLOG)inbox.removeFirst();
        inbox.add(new Receipt(new String(wire,start,wire.length-start,StandardCharsets.US_ASCII),now,this,version));
        return true;
    }
    Receipt poll(){check();return ready&&!closed?inbox.poll():null;}
    void close(){check();closed=true;ready=false;inbox.clear();version++;}
    private static boolean printable(int c){
        return c>='0'&&c<='9'||c>='A'&&c<='Z'||c>='a'&&c<='z'||" !?.,".indexOf(c)>=0;
    }
    private static byte[] plain(String input){
        if(input==null||input.length()>MAX_TEXT)return null;
        for(int i=0;i<input.length();i++)if(!printable(input.charAt(i)))return null;
        String text=input.trim();
        return text.isEmpty()?null:text.getBytes(StandardCharsets.US_ASCII);
    }
}
