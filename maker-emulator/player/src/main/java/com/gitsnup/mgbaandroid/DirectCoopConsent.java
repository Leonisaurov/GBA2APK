package com.gitsnup.mgbaandroid;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.util.Arrays;
import java.util.function.Supplier;

/** Owner-thread-only second gate. TLS acceptance alone is never a play grant. */
final class DirectCoopConsent {
    static final int REQUEST=1,ACCEPT=2,REJECT=3,CANCEL=4,IDENTITY=5;
    static final int IDLE=0,INCOMING=1,OUTGOING=2,AGREED=3;
    static final long TTL=30_000, U32=0xffffffffL;
    interface Send {void send(byte[] payload)throws IOException;}
    static final class Identity {
        final String name;final int look;
        Identity(String n,int l){
            if(l<0||l>1||n==null||!n.matches("[A-Za-z0-9][A-Za-z0-9 ._'\\-]{0,6}")||!n.equals(n.trim()))
                throw new IllegalArgumentException("identity");
            name=n;look=l;
        }
        static Identity local(String input,int l){
            String s=Normalizer.normalize(input==null?"":input.substring(0,Math.min(64,input.length())),Normalizer.Form.NFKD)
                .replaceAll("\\p{M}","").replaceAll("[^A-Za-z0-9 ._'\\-]","").replaceAll("^[^A-Za-z0-9]+","");
            s=s.substring(0,Math.min(s.length(),7)).trim();
            return new Identity(s.isEmpty()?"Player":s,l);
        }
        byte[] nativeName(){return Arrays.copyOf(name.getBytes(StandardCharsets.US_ASCII),8);}
    }
    static final class Scene {
        final long seq;
        final int map,x,y,flags;
        Scene(long s,int m,int x0,int y0,int f){
            if(s<=0||s>U32||m<0||m>65535||x0<0||x0>4095||y0<0||y0>4095||f<0||f>7)throw new IllegalArgumentException("scene");
            seq=s;map=m;x=x0;y=y0;flags=f;
        }
    }
    private final int parity;
    private final Supplier<Identity> identity;
    private final Send out;
    private long slot,next,maxRemote,deadline,clock,rxSeq;
    private int status;
    private Identity remote;
    private boolean requesterCommitted;
    private Scene scene;
    DirectCoopConsent(boolean host,Supplier<Identity> identity,Send out){
        parity=host?0:1;next=host?0:-1;this.identity=identity;this.out=out;
    }
    int status(){return status;}
    long grant(){return slot;}
    long timeLeft(long now){return Math.max(0,deadline-now);}
    boolean allowed(){return status==AGREED&&remote!=null;}
    Identity remote(){return allowed()?remote:null;}
    Scene scene(){return allowed()?scene:null;}
    private void clear(){status=IDLE;slot=deadline=rxSeq=0;remote=null;scene=null;requesterCommitted=false;}
    static byte[] frame(int type,long id,Identity ident){
        if(type<REQUEST||type>IDENTITY||id<1||id>U32||(type==IDENTITY)!=(ident!=null))
            throw new IllegalArgumentException("envelope");
        ByteBuffer a=ByteBuffer.allocate(16);
        a.put((byte)4).put((byte)3).put((byte)type).put((byte)(ident==null?0:ident.look)).putInt((int)id);
        if(ident!=null){byte[] x=ident.name.getBytes(StandardCharsets.US_ASCII);a.put((byte)x.length).put(x);}
        return a.array();
    }
    void tick(long now)throws IOException{
        if(now<0||now<clock||now>Long.MAX_VALUE-TTL)throw new IOException("invalid time");
        clock=now;
        if(status!=IDLE&&!allowed()&&now>=deadline){
            long old=slot;int action=status==INCOMING?REJECT:CANCEL;
            clear();out.send(frame(action,old,null));
        }
    }
    void offer(long now)throws IOException{
        tick(now);
        if(status!=IDLE)return;
        if(next>U32-2)throw new IOException("request IDs exhausted");
        slot=next+=2;status=OUTGOING;deadline=now+TTL;out.send(frame(REQUEST,slot,null));
    }
    // An explicit withdrawal wins only before the requester processes ACCEPT.
    // FIFO TLS orders a CANCEL ahead of any next request; IDs are never reused.
    boolean withdraw(long now)throws IOException{
        tick(now);
        if(status!=OUTGOING)return false;
        long old=slot;
        clear();
        out.send(frame(CANCEL,old,null));
        return true;
    }
    void respond(boolean accept,long now)throws IOException{
        tick(now);
        if(status!=INCOMING)return;
        long id=slot;
        if(!accept){clear();out.send(frame(REJECT,id,null));return;}
        status=AGREED;deadline=now+TTL;
        // Keep ACK anonymous. A CANCEL may already be on the wire; the
        // requester's first IDENTITY is also its irrevocable commitment.
        out.send(frame(ACCEPT,id,null));
    }
    void receive(byte[] b,long now)throws IOException{
        tick(now);
        if(b==null||b.length!=16||b[1]!=3)throw new IOException("v3 frame");
        ByteBuffer r=ByteBuffer.wrap(b);
        if(b[0]==3){
            long id=Integer.toUnsignedLong(r.getInt(2)),seq=Integer.toUnsignedLong(r.getInt(6));
            if(id==0||seq==0||b[15]<0||b[15]>7)throw new IOException("invalid v3 scene");
            if(allowed()&&slot==id&&seq>rxSeq){
                scene=new Scene(seq,Short.toUnsignedInt(r.getShort(10)),
                    (Byte.toUnsignedInt(b[12])<<4)|(Byte.toUnsignedInt(b[13])>>>4),
                    ((b[13]&15)<<8)|Byte.toUnsignedInt(b[14]),b[15]);
                rxSeq=seq;
            }
            return;
        }
        if(b[0]!=4||b[2]<REQUEST||b[2]>IDENTITY)throw new IOException("v3 control");
        int type=b[2],len=Byte.toUnsignedInt(b[8]);long id=Integer.toUnsignedLong(r.getInt(4));
        if(id==0||len>7||type!=IDENTITY&&(len!=0||b[3]!=0))throw new IOException("control fields");
        for(int i=9+len;i<16;i++)if(b[i]!=0)throw new IOException("control padding");
        Identity peer=null;
        if(type==IDENTITY){
            try{peer=new Identity(new String(b,9,len,StandardCharsets.US_ASCII),b[3]);}
            catch(IllegalArgumentException e){throw new IOException("invalid peer identity",e);}
        }
        if(type==REQUEST){
            if((id&1)==parity)throw new IOException("wrong requester role");
            if(id<=maxRemote)return;
            maxRemote=id;
            if(status!=IDLE){
                if(status==OUTGOING){long own=slot;clear();out.send(frame(CANCEL,own,null));}
                out.send(frame(REJECT,id,null));return;
            }
            status=INCOMING;slot=id;deadline=now+TTL;return;
        }
        if(id!=slot)return;
        if(type==ACCEPT&&status==OUTGOING){
            Identity local=identity.get();
            status=AGREED;deadline=now+TTL;requesterCommitted=true;
            out.send(frame(IDENTITY,id,local));
        }
        if(type==REJECT&&status==OUTGOING||type==CANCEL&&status!=IDLE&&!allowed()){clear();return;}
        if(type==IDENTITY&&status==AGREED&&remote==null){
            if(!requesterCommitted)out.send(frame(IDENTITY,id,identity.get()));
            remote=peer;
        }
    }
    byte[] publish(Scene s){
        if(!allowed())return null;
        return ByteBuffer.allocate(16).put((byte)3).put((byte)3).putInt((int)slot).putInt((int)s.seq)
            .putShort((short)s.map).put((byte)(s.x>>>4)).put((byte)(((s.x&15)<<4)|(s.y>>>8)))
            .put((byte)s.y).put((byte)s.flags).array();
    }
}
