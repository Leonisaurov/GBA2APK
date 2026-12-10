package com.gitsnup.mgbaandroid;

import java.io.*;
import java.net.*;
import java.util.concurrent.*;
import javax.net.ssl.*;

final class ClassicAsyncChannelTest {
    static final byte[] TOKEN=new byte[24];
    static final class Gate extends FilterOutputStream {
        volatile boolean block;
        final CountDownLatch entered=new CountDownLatch(1),released=new CountDownLatch(1);
        Gate(OutputStream out){super(out);}
        public void write(byte[] data,int offset,int len)throws IOException{
            if(block){
                entered.countDown();
                try{if(!released.await(3,TimeUnit.SECONDS))throw new IOException("gate timeout");}
                catch(InterruptedException e){throw new IOException(e);}
            }
            for(int i=0;i<len;i+=31)out.write(data,offset+i,Math.min(31,len-i));
        }
    }
    static DirectLinkOwner.Packet pkt(int kind,int round,int word){
        return new DirectLinkOwner.Packet(kind,1,round,word,kind==0?0:3);
    }
    static void check(boolean condition){if(!condition)throw new AssertionError();}
    static void expect(ClassicAsyncChannel ch,int kind,int round,int word)throws Exception{
        long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(2);
        DirectLinkOwner.Packet p;
        while((p=ch.poll())==null && !ch.isClosed() && System.nanoTime()<until)Thread.sleep(1);
        check(p!=null && p.kind==kind && p.epoch==1 && p.round==round && p.word==word && p.baud==(kind==0?0:3));
    }
    static void awaitClosed(ClassicAsyncChannel ch)throws InterruptedException{
        long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(2);
        while(!ch.isClosed() && System.nanoTime()<until)Thread.sleep(1);
        check(ch.isClosed());check(ch.poll()==null);check(!ch.send(pkt(0,0,0)));
    }
    static void run(SSLContext server,byte[] pin,String proto,int test)throws Exception {
        try(ServerSocket listener=new ServerSocket(0,1,InetAddress.getLoopbackAddress());
            Socket ga=new Socket(listener.getInetAddress(),listener.getLocalPort());Socket ha=listener.accept()) {
            Gate gate=new Gate(ha.getOutputStream());
            SSLEngine h=server.createSSLEngine(),g=StreamTlsLabTest.client(pin).createSSLEngine();
            h.setUseClientMode(false);g.setUseClientMode(true);
            h.setEnabledProtocols(new String[]{proto});g.setEnabledProtocols(new String[]{proto});
            try(StreamTlsLab host=new StreamTlsLab(h,ha.getInputStream(),gate,()->{ha.close();gate.released.countDown();});
                StreamTlsLab guest=new StreamTlsLab(g,ga.getInputStream(),new Gate(ga.getOutputStream()),ga)) {
                StreamTlsLabTest.denied(()->new ClassicAsyncChannel(host));
                Future<?> invited=StreamTlsLabTest.THREADS.submit(()->{host.handshake();host.host(TOKEN,()->test!=3);return null;});
                guest.handshake();
                if(test==3){
                    StreamTlsLabTest.denied(()->{guest.guest(TOKEN);return null;});
                    try{invited.get(3,TimeUnit.SECONDS);throw new AssertionError();}
                    catch(ExecutionException expected){check(expected.getCause() instanceof IOException);}
                    StreamTlsLabTest.denied(()->new ClassicAsyncChannel(host));
                    StreamTlsLabTest.denied(()->new ClassicAsyncChannel(guest));
                    return;
                }
                guest.guest(TOKEN);
                invited.get(3,TimeUnit.SECONDS);
                if(test==4){
                    Future<Long> checkHost=StreamTlsLabTest.THREADS.submit(()->ClassicAsyncTranscript.exchange(host,true));
                    check(ClassicAsyncTranscript.exchange(guest,false)>0);
                    check(checkHost.get(3,TimeUnit.SECONDS)>0);
                    return;
                }
                ClassicAsyncChannel a=new ClassicAsyncChannel(host),b=new ClassicAsyncChannel(guest);
                try{
                    StreamTlsLabTest.denied(()->new ClassicAsyncChannel(host));
                    if(test==0){
                        // Guest must be able to send before host writes anything.
                        check(b.send(pkt(0,0,1)));expect(a,0,0,1);
                        check(a.send(pkt(0,0,1)));expect(b,0,0,1);
                        long start=System.nanoTime();
                        for(int i=1;i<=100;i++){
                            check(a.send(pkt(1,i,i)));
                            check(b.send(pkt(2,i,0xffff-i)));
                            expect(a,2,i,0xffff-i);expect(b,1,i,i);
                        }
                        long elapsed=TimeUnit.NANOSECONDS.toMicros(System.nanoTime()-start);
                        System.out.println("HOST loopback measured 100 bilateral rounds in "+elapsed+" us; not Bluetooth RTT");
                        a.close();awaitClosed(a);awaitClosed(b);
                    }else if(test==1){
                        // Block host encrypted writer while guest still sends MODE.
                        gate.block=true;
                        check(a.send(pkt(0,0,1)));check(gate.entered.await(2,TimeUnit.SECONDS));
                        check(b.send(pkt(0,0,1)));expect(a,0,0,1);
                        Future<?> fill=StreamTlsLabTest.THREADS.submit(()->{
                            for(int i=1;i<=ClassicAsyncChannel.CAP;i++)check(a.send(pkt(1,i,i)));
                            check(!a.send(pkt(1,ClassicAsyncChannel.CAP+1,1)));
                        });
                        fill.get(1,TimeUnit.SECONDS);awaitClosed(a);awaitClosed(b);
                    }else{
                        // Let peer overflow an undrained receive queue.
                        for(int i=1;i<=ClassicAsyncChannel.CAP+1;i++){
                            check(a.send(pkt(1,i,i)));
                            Thread.sleep(12);
                        }
                        awaitClosed(b);awaitClosed(a);
                    }
                }finally{a.close();b.close();}
            }
        }
    }
}
