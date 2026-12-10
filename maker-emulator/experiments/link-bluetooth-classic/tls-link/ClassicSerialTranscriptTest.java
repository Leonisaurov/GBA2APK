package com.gitsnup.mgbaandroid;

import java.io.*;
import java.security.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import javax.net.ssl.*;

public final class ClassicSerialTranscriptTest {
    enum Case { ACCEPT, STALE, WRONG_PIN, WRONG_TOKEN, REJECT }
    static final byte[] TOKEN=new byte[24];

    static void run(SSLContext server,byte[] pin,String proto,Case trial) throws Exception {
        PipedInputStream fromHost=new PipedInputStream(131072),fromGuest=new PipedInputStream(131072);
        PipedOutputStream toHost=new PipedOutputStream(fromGuest),toGuest=new PipedOutputStream(fromHost);
        Closeable close=()->{toHost.close();toGuest.close();};
        byte[] realPin=pin.clone(),token=TOKEN.clone();
        if(trial==Case.WRONG_PIN)realPin[0]^=1;
        if(trial==Case.WRONG_TOKEN)token[0]^=1;
        SSLEngine h=server.createSSLEngine(),g=StreamTlsLabTest.client(realPin).createSSLEngine();
        h.setUseClientMode(false);g.setUseClientMode(true);
        h.setEnabledProtocols(new String[]{proto});g.setEnabledProtocols(new String[]{proto});
        AtomicInteger approves=new AtomicInteger();
        try(StreamTlsLab host=new StreamTlsLab(h,fromGuest,StreamTlsLabTest.fragment(toGuest),close);
            StreamTlsLab guest=new StreamTlsLab(g,fromHost,StreamTlsLabTest.fragment(toHost),close)) {
            StreamTlsLabTest.denied(()->{ClassicSerialTranscript.host(host,7,2);return null;});
            Future<Boolean> remote=StreamTlsLabTest.THREADS.submit(()->{
                try {
                    host.handshake();
                    host.host(TOKEN,()->{approves.incrementAndGet();return trial!=Case.REJECT;});
                    ClassicSerialTranscript.host(host,7,2);
                    host.shutdown();
                    return true;
                } catch(IOException refused) {
                    if(trial==Case.ACCEPT)throw refused;
                    return false;
                } finally {
                    if(trial!=Case.ACCEPT)close.close();
                }
            });
            try {
                guest.handshake();guest.guest(token);
                if(trial==Case.STALE){
                    ClassicSerialTranscript.require(ClassicSerialTranscript.read(guest),1,7,2,0x1234,2);
                    ClassicSerialTranscript.write(guest,new DirectLanWire.Event(2,7,1,0xabcd,2));
                } else {
                    StreamTlsLabTest.ok(trial==Case.ACCEPT);
                    ClassicSerialTranscript.guest(guest,7,2);
                    guest.expectEnd();
                }
            } catch(IOException denied) {
                if(trial==Case.ACCEPT || trial==Case.STALE)throw denied;
                close.close();
            }
            StreamTlsLabTest.ok(remote.get(8,TimeUnit.SECONDS)==(trial==Case.ACCEPT));
            StreamTlsLabTest.ok(approves.get()==
                ((trial==Case.WRONG_PIN || trial==Case.WRONG_TOKEN)?0:1));
        }
    }
    public static void main(String[] args) throws Exception {
        final char[] pass="lab-only-transcript".toCharArray();
        KeyStore ks=KeyStore.getInstance("PKCS12");
        try(InputStream in=new FileInputStream(args[0])){ks.load(in,pass);}
        KeyManagerFactory km=KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
        km.init(ks,pass);
        SSLContext server=SSLContext.getInstance("TLS");server.init(km.getKeyManagers(),null,null);
        byte[] pin=MessageDigest.getInstance("SHA-256").digest(ks.getCertificate("probe").getEncoded());
        try {
            for(String version:new String[]{"TLSv1.2","TLSv1.3"})
            {
                for(Case trial:Case.values()){
                    run(server,pin,version,trial);
                    System.out.println("PASS typed serial TLS stream "+version+" "+trial);
                }
                for(int i=0;i<4;i++){
                    ClassicAsyncChannelTest.run(server,pin,version,i);
                    System.out.println("PASS async Classic Link channel "+version+" case "+i);
                }
            }
        } finally {StreamTlsLabTest.THREADS.shutdownNow();}
    }
}
