package com.gitsnup.mgbaandroid;

import java.io.*;
import java.net.*;
import java.nio.file.*;
import java.security.*;
import java.security.cert.X509Certificate;
import java.util.concurrent.*;
import javax.net.ssl.*;

public final class DirectLanTest {
    private static void ok(boolean condition){if(!condition)throw new AssertionError();}
    private static void fail(Callable<?> action) throws Exception {
        try{action.call();throw new AssertionError("accepted");}
        catch(IOException|GeneralSecurityException|IllegalArgumentException expected){}
    }
    private static void waitFor(Callable<Boolean> f) throws Exception {
        long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(8);
        while(!f.call()){if(System.nanoTime()>until)throw new AssertionError("timeout");Thread.sleep(10);}
    }
    private static void same(DirectLanWire.Event a,DirectLanWire.Event b){
        ok(a.kind==b.kind&&a.epoch==b.epoch&&a.round==b.round&&a.word==b.word&&a.baud==b.baud);
    }
    public static void main(String[] args) throws Exception {
        KeyStore store=KeyStore.getInstance("PKCS12");char[] pass="lab-only-password".toCharArray();
        try(InputStream in=Files.newInputStream(Paths.get(args[0]))){store.load(in,pass);}
        KeyManagerFactory km=KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());km.init(store,pass);
        X509Certificate cert=(X509Certificate)store.getCertificate("test");
        InetAddress localhost=InetAddress.getByAddress(new byte[]{127,0,0,1});
        ExecutorService e=Executors.newSingleThreadExecutor();
        try{
            try(DirectLanTls.Host h=new DirectLanTls.Host(localhost,km.getKeyManagers(),cert,true)){
                final String code=h.invite.encode();
                for(String bad:new String[]{code,code.replace("127.0.0.1","8.8.8.8"),
                    code.replace("127.0.0.1","local.test"),code.replace("127.0.0.1","192.168.1.256"),
                    code.replace("127.0.0.1","192.168.01.2"),code.replaceFirst(":[0-9]+:",":65536:"),
                    code+"!",code.replace("gbalink1","gbalink2")})fail(()->DirectLanTls.parse(bad));
                ok(DirectLanTls.parse(code.replace("127.0.0.1","192.168.1.2")).addr.isSiteLocalAddress());
                Future<SSLSocket> accepted=e.submit(()->h.accept(()->true));
                try(DirectLanWire guest=new DirectLanWire(DirectLanTls.join(DirectLanTls.parse(code,true)));
                    DirectLanWire host=new DirectLanWire(accepted.get(8,TimeUnit.SECONDS))){
                    DirectLanWire.Event[] tests={new DirectLanWire.Event(0,1,0,1,0),
                        new DirectLanWire.Event(1,7,1,0xf123,2),new DirectLanWire.Event(2,7,0xffffffffL,0x2345,3)};
                    for(DirectLanWire.Event p:tests){
                        for(int side=0;side<2;side++){
                            DirectLanWire tx=side==0?guest:host,rx=side==0?host:guest;
                            ok(tx.send(p));DirectLanWire.Event[] got={null};
                            waitFor(()->(got[0]=rx.poll())!=null);same(p,got[0]);
                        }
                    }
                    // Flood the peer's bounded receive buffer, which must close instead of dropping records.
                    for(int i=0;i<100;i++)if(!guest.send(tests[1]))break;
                    waitFor(()->host.isClosed()&&guest.isClosed());
                }
                fail(()->h.accept(()->true));
            }
            for(int n=0;n<3;n++)try(DirectLanTls.Host h=new DirectLanTls.Host(localhost,km.getKeyManagers(),cert,true)){
                String[] f=h.invite.encode().split(":");
                if(n<2){int i=n==0?3:4;f[i]=(f[i].startsWith("A")?"B":"A")+f[i].substring(1);}
                final String bad=String.join(":",f);
                Future<Void> server=e.submit(()->{
                    try(SSLSocket s=h.accept(()->false)){throw new AssertionError("accepted");}
                    catch(IOException expected){return null;}
                });
                fail(()->DirectLanTls.join(DirectLanTls.parse(bad,true)));
                server.get(8,TimeUnit.SECONDS);
            }
            fail(()->new DirectLanWire.Event(0,1,0,0,1));
            fail(()->new DirectLanWire.Event(1,1,0,1,0));
            fail(()->new DirectLanWire.Event(3,1,1,1,0));
            fail(()->new DirectLanWire.Event(1,0,1,1,0));
            fail(()->new DirectLanWire.Event(2,1,1,65536,0));
        }finally{e.shutdownNow();}
        System.out.println("PASS local TLS pin/secret, bilateral approval, both directions, fixed events, queue cap and fail-closed input");
    }
}
