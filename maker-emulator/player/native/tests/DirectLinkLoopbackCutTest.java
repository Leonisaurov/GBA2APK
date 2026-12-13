package com.gitsnup.mgbaandroid;

import java.io.*;
import java.lang.reflect.Constructor;
import java.net.*;
import java.util.concurrent.TimeUnit;

/** Real TCP half-close, production wire/owner, synthetic core; no TLS authentication claim. */
public final class DirectLinkLoopbackCutTest {
    static int checks;
    static void check(boolean yes,String detail){
        checks++;
        if(!yes)throw new AssertionError(detail);
    }
    static final class Pair implements AutoCloseable{
        final Socket owner,peer;
        final DataInputStream in;final DataOutputStream out;
        final DirectLanChannel channel;
        Pair()throws Exception{
            InetAddress loop=InetAddress.getByAddress(new byte[]{127,0,0,1});
            try(ServerSocket server=new ServerSocket(0,1,loop)){
                peer=new Socket(loop,server.getLocalPort());
                owner=server.accept();
            }
            peer.setSoTimeout(2500);
            in=new DataInputStream(peer.getInputStream());out=new DataOutputStream(peer.getOutputStream());
            // Only the harness bypasses TLS to exercise exact TCP read and EOF handling without keys.
            Constructor<DirectLanTls.AuthorizedStream> builder=DirectLanTls.AuthorizedStream.class
                    .getDeclaredConstructor(InputStream.class,OutputStream.class,Closeable.class);
            builder.setAccessible(true);
            channel=new DirectLanChannel(new DirectLanWire(builder.newInstance(owner.getInputStream(),owner.getOutputStream(),owner)));
        }
        public void close()throws IOException{channel.close();peer.close();owner.close();}
        void awaitClosed()throws Exception{
            long end=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
            while(!channel.isClosed()&&System.nanoTime()<end)Thread.sleep(1);
            check(channel.isClosed(),"reader did not publish actual TCP FIN");
        }
    }
    static final class Core implements DirectLinkOwner.Core {
        boolean held;int begins,cancels,work,accepts;
        public int begin(long h,long g,int r){if(held)return 0;held=true;begins++;return 1;}
        public boolean multi(long h){return true;}
        public boolean peer(long h,long g,boolean m){return held;}
        public int transfer(long h){return 1;}
        public boolean take(long h,long[] e){return false;}
        public boolean accept(long h,long g,DirectLinkOwner.Packet e){accepts++;return true;}
        public int work(long h,int k,int b,int[] p){work++;return DirectLinkOwner.NATIVE_WAIT;}
        public void cancel(long h){held=false;cancels++;}
    }
    static void ready(DirectLinkOwner link,Pair p,long now)throws Exception{
        check(link.start(1,0,p.channel),"reservation failed");
        check(link.render(1,0,new int[1],now)==DirectLinkOwner.PENDING,"owner did not enter wait");
        DirectLanWire.Event evt=DirectLanWire.readEvent(p.in);
        check(evt.kind==0&&evt.epoch==1&&evt.word==1,"fresh wire did not announce its own MODE");
    }
    public static void main(String[] args)throws Exception{
        Core core=new Core();
        DirectLinkOwner link=new DirectLinkOwner(core);
        try(Pair first=new Pair();Pair second=new Pair()){
            ready(link,first,0);
            // Valid ANSWER prefix, deliberately stop midway through its round field.
            first.out.writeByte(2);first.out.writeByte(0);first.out.writeShort(123);
            first.out.writeLong(1);first.out.writeShort(0);first.out.flush();
            first.peer.shutdownOutput();
            first.awaitClosed();
            check(link.render(1,0,new int[1],1)==DirectLinkOwner.SOLO,"cut should end this reservation, not reenter wait");
            check(!core.held&&core.cancels==1&&core.accepts==0&&core.work==1,"partial response progressed the core or leaked reservation");
            check(link.status().contains("Se perdió la conexión"),"transport cut was shown as voluntary");
            ready(link,second,2);
            first.channel.close(); // Idempotent late teardown from retired channel.
            check(link.render(1,0,new int[1],3)==DirectLinkOwner.PENDING&&core.held&&core.cancels==1,
                    "late old-wire close changed the replacement reservation");
            link.stopByUser();
            check(!core.held&&core.cancels==2&&core.begins==2&&link.status().contains("Saliste de Link"),
                    "voluntary close was not independent of the prior transport cut");
            check(second.in.read()==-1,"voluntary close did not deliver EOF to the second loopback peer");
        }
        System.out.println("PASS Link TCP partial answer/FIN, independent replacement and voluntary close checks="+checks);
    }
}
