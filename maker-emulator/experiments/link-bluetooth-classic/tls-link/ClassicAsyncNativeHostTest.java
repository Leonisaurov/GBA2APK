package com.gitsnup.mgbaandroid;

import java.io.*;
import java.net.*;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.security.*;
import java.util.concurrent.*;
import javax.net.ssl.*;

/** The normal two-native-core Player harness, substituting the Classic async channel only. */
public final class ClassicAsyncNativeHostTest {
    private static void trial(SSLContext server,byte[] pin,String version,Path dir,boolean drop,
                              ExecutorService jobs) throws Exception{
        byte[] token=new byte[24];
        new SecureRandom().nextBytes(token);
        SSLEngine h=server.createSSLEngine(),g=StreamTlsLabTest.client(pin).createSSLEngine();
        h.setUseClientMode(false);g.setUseClientMode(true);
        h.setEnabledProtocols(new String[]{version});g.setEnabledProtocols(new String[]{version});
        try(ServerSocket listener=new ServerSocket(0,1,InetAddress.getLoopbackAddress());
            Socket guest=new Socket(listener.getInetAddress(),listener.getLocalPort());
            Socket host=listener.accept();
            StreamTlsLab a=new StreamTlsLab(h,host.getInputStream(),
                StreamTlsLabTest.fragment(host.getOutputStream()),host);
            StreamTlsLab b=new StreamTlsLab(g,guest.getInputStream(),
                StreamTlsLabTest.fragment(guest.getOutputStream()),guest)){
            host.setSoTimeout(10000);guest.setSoTimeout(10000);
            Future<?> accept=jobs.submit(()->{a.handshake();a.host(token,()->true);return null;});
            b.handshake();b.guest(token);
            accept.get(5,TimeUnit.SECONDS);
            ClassicAsyncChannel ac=new ClassicAsyncChannel(a),bc=new ClassicAsyncChannel(b);
            try{
                String base="classic-"+version+(drop?"-drop-":"-delay-");
                long ms=DirectLinkTlsHostTest.runChannels(dir.resolve(base+"0.gba").toString(),
                    dir.resolve(base+"1.gba").toString(),drop,ac,bc,jobs);
                System.out.println("PASS "+version+(drop?
                    " async Classic + two JNI cores: interrupted pending answer; no invented transfer; solo state restored":
                    " async Classic + two JNI cores: 8 authentic transfers per guest across 2 cable epochs")
                    +"; measured frozen owner wait "+ms+" ms");
            }finally{ac.close();bc.close();}
        }finally{java.util.Arrays.fill(token,(byte)0);}
    }
    public static void main(String[] args)throws Exception{
        System.load(args[0]);
        KeyStore store=KeyStore.getInstance("PKCS12");
        char[] pass="lab-only-password".toCharArray();
        try(InputStream in=Files.newInputStream(Paths.get(args[1]))){store.load(in,pass);}
        KeyManagerFactory km=KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
        km.init(store,pass);
        SSLContext server=SSLContext.getInstance("TLS");server.init(km.getKeyManagers(),null,null);
        byte[] pin=MessageDigest.getInstance("SHA-256").digest(store.getCertificate("test").getEncoded());
        ExecutorService jobs=Executors.newFixedThreadPool(3,r->{
            Thread t=new Thread(r,"ClassicAsyncNativeTest");t.setDaemon(true);return t;
        });
        try{
            for(String v:new String[]{"TLSv1.2","TLSv1.3"}){
                trial(server,pin,v,Paths.get(args[2]),false,jobs);
                trial(server,pin,v,Paths.get(args[2]),true,jobs);
            }
        }finally{jobs.shutdownNow();}
    }
}
