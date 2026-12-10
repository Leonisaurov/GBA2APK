package com.gitsnup.mgbaandroid;

import java.io.*;
import java.nio.file.*;
import java.security.*;
import java.security.cert.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import javax.net.ssl.*;

public final class StreamTlsLabTest {
    static final byte[] DATA={1,2,(byte)0xf1,0x23,0,0,0,0,0,0,0,7,0,0,0,1};
    static final byte[] TOKEN=new byte[24];
    static final ExecutorService THREADS=Executors.newCachedThreadPool(r->{Thread t=new Thread(r);t.setDaemon(true);return t;});
    enum Case {ACCEPT, WRONG_PIN, WRONG_TOKEN, REJECT, TRUNCATE}
    static void ok(boolean condition){if(!condition)throw new AssertionError();}
    static void denied(Callable<?> c) throws Exception {
        try{c.call();throw new AssertionError("expected refusal");}catch(SSLException expected){}
    }
    static OutputStream fragment(OutputStream out){
        return new FilterOutputStream(out){
            @Override public void write(byte[] b,int off,int len) throws IOException {
                while(len>0){int n=Math.min(len,13);out.write(b,off,n);out.flush();off+=n;len-=n;}
            }
        };
    }
    static SSLContext client(byte[] pin) throws Exception {
        SSLContext ctx=SSLContext.getInstance("TLS");
        ctx.init(null,new TrustManager[]{new X509TrustManager(){
            public X509Certificate[] getAcceptedIssuers(){return new X509Certificate[0];}
            public void checkClientTrusted(X509Certificate[] c,String t) throws CertificateException {throw new CertificateException();}
            public void checkServerTrusted(X509Certificate[] c,String t) throws CertificateException {
                try{
                    if(c==null||c.length==0||!MessageDigest.isEqual(pin,MessageDigest.getInstance("SHA-256").digest(c[0].getEncoded())))
                        throw new CertificateException("pin mismatch");
                }catch(NoSuchAlgorithmException e){throw new CertificateException(e);}
            }
        }},null);
        return ctx;
    }
    static void test(SSLContext server,byte[] pin,Case kind,String version) throws Exception {
        PipedInputStream left=new PipedInputStream(131072),right=new PipedInputStream(131072);
        PipedOutputStream toLeft=new PipedOutputStream(left),toRight=new PipedOutputStream(right);
        Closeable close=()->{toLeft.close();toRight.close();};
        byte[] p=pin.clone();if(kind==Case.WRONG_PIN)p[0]^=1;
        SSLEngine h=server.createSSLEngine(),g=client(p).createSSLEngine();
        h.setUseClientMode(false);g.setUseClientMode(true);
        h.setEnabledProtocols(new String[]{version});g.setEnabledProtocols(new String[]{version});
        AtomicInteger approvals=new AtomicInteger();
        try(StreamTlsLab host=new StreamTlsLab(h,left,fragment(toRight),close);
            StreamTlsLab guest=new StreamTlsLab(g,right,fragment(toLeft),close)){
            Future<Boolean> remote=THREADS.submit(()->{
                try{
                    host.handshake();
                    denied(()->{host.payload(DATA);return null;});
                    host.host(TOKEN,()->{approvals.incrementAndGet();return kind!=Case.REJECT;});
                    ok(Arrays.equals(DATA,host.payload(DATA.length)));
                    host.payload(DATA);
                    if(kind==Case.TRUNCATE){toRight.close();return true;}
                    host.shutdown();host.expectEnd();return true;
                }catch(IOException e){toRight.close();if(kind==Case.ACCEPT||kind==Case.TRUNCATE)throw e;return false;}
            });
            boolean accepted=StreamTlsLab.bounded(THREADS,()->{
                try{
                    guest.handshake();
                    denied(()->{guest.payload(DATA);return null;});
                    byte[] token=TOKEN.clone();if(kind==Case.WRONG_TOKEN)token[0]^=1;
                    guest.guest(token);
                    guest.payload(DATA);ok(Arrays.equals(DATA,guest.payload(DATA.length)));
                    if(kind==Case.TRUNCATE){
                        try{guest.expectEnd();throw new AssertionError("truncation accepted");}
                        catch(EOFException expected){return true;}
                    }
                    guest.expectEnd();guest.shutdown();return true;
                }catch(IOException e){toLeft.close();if(kind==Case.ACCEPT||kind==Case.TRUNCATE)throw e;return false;}
            },close,4000);
            boolean happy=kind==Case.ACCEPT||kind==Case.TRUNCATE;
            ok(accepted==happy&&remote.get(4,TimeUnit.SECONDS)==happy);
            ok(approvals.get()==((kind==Case.WRONG_PIN||kind==Case.WRONG_TOKEN)?0:1));
        }
    }
    static void timeout(SSLContext context) throws Exception {
        SSLEngine engine=context.createSSLEngine();engine.setUseClientMode(false);
        CountDownLatch entered=new CountDownLatch(1),closed=new CountDownLatch(1),exited=new CountDownLatch(1);
        InputStream silent=new InputStream(){
            public int read() throws IOException {
                entered.countDown();
                try{closed.await();}catch(InterruptedException e){Thread.currentThread().interrupt();}
                return -1;
            }
        };
        try(StreamTlsLab wire=new StreamTlsLab(engine,silent,new ByteArrayOutputStream(),closed::countDown)){
            try{
                StreamTlsLab.bounded(THREADS,()->{try{wire.handshake();return null;}finally{exited.countDown();}},wire,250);
                throw new AssertionError("silent peer did not time out");
            }catch(TimeoutException expected){
                ok(entered.getCount()==0&&closed.getCount()==0&&exited.await(2,TimeUnit.SECONDS));
            }
        }
    }
    public static void main(String[] args) throws Exception {
        KeyStore ks=KeyStore.getInstance("PKCS12");
        char[] pass="lab-ephemeral-password".toCharArray();
        try(InputStream in=Files.newInputStream(Paths.get(args[0]))){ks.load(in,pass);}
        KeyManagerFactory km=KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());km.init(ks,pass);
        SSLContext server=SSLContext.getInstance("TLS");server.init(km.getKeyManagers(),null,null);
        byte[] pin=MessageDigest.getInstance("SHA-256").digest(ks.getCertificate("probe").getEncoded());
        try{
            for(String version:new String[]{"TLSv1.2","TLSv1.3"})
                for(Case c:Case.values()){test(server,pin,c,version);System.out.println("PASS fragmented stream "+version+" "+c);}
            timeout(server);System.out.println("PASS silent stream timeout closes carrier and unblocks owner");
        }finally{THREADS.shutdownNow();}
    }
}
