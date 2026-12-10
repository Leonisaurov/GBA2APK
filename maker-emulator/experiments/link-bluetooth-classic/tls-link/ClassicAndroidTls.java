package com.gitsnup.mgbaandroid;

import java.io.*;
import java.security.*;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import java.util.Arrays;
import java.util.Base64;
import java.util.function.BooleanSupplier;
import javax.net.ssl.*;

/** Disposable Android RFCOMM adapter; it doesn't own socket selection or UI. */
public final class ClassicAndroidTls {
    private static final Base64.Encoder OUT=Base64.getUrlEncoder().withoutPadding();
    private static final Base64.Decoder IN=Base64.getUrlDecoder();
    private static final String PREFIX="CB1.";
    private static final int PIN=32, TOKEN=24;

    public static final class Host implements Closeable {
        private final DirectLanKeys keys;
        private final byte[] token=new byte[TOKEN];
        private final SSLContext context;
        private boolean used, closed;
        public Host() throws Exception {
            keys=DirectLanKeys.create();
            try{
                new SecureRandom().nextBytes(token);
                context=SSLContext.getInstance("TLS");
                context.init(keys.managers,null,null);
            }catch(Exception ex){close();throw ex;}
        }
        public String invite() throws Exception {
            if(closed || used)throw new IOException("Invite retired");
            byte[] pin=sha(keys.certificate);
            return PREFIX+OUT.encodeToString(pin)+"."+OUT.encodeToString(token);
        }
        public long exchange(InputStream in,OutputStream out,Closeable socket,BooleanSupplier approval, boolean async,android.content.Context fixture)
                throws IOException {
            if(closed || used)throw new IOException("Invite retired");
            used=true;
            SSLEngine engine=context.createSSLEngine();engine.setUseClientMode(false);
            try(StreamTlsLab channel=new StreamTlsLab(engine,in,out,socket)){
                channel.handshake();
                channel.host(token,approval);
                if(fixture!=null)return ClassicNativePlayer.play(fixture,channel,true);
                if(async)return ClassicAsyncTranscript.exchange(channel,true);
                ClassicSerialTranscript.host(channel,7,1);
                channel.shutdown();
                return -1;
            }
        }
        @Override public void close(){
            closed=true;
            Arrays.fill(token,(byte)0);
            keys.close();
        }
    }
    private static byte[] sha(X509Certificate cert) throws GeneralSecurityException {
        return MessageDigest.getInstance("SHA-256").digest(cert.getEncoded());
    }
    static byte[][] decode(String invite){
        if(invite==null || !invite.matches("CB1\\.[A-Za-z0-9_-]{43}\\.[A-Za-z0-9_-]{32}"))
            throw new IllegalArgumentException("Malformed lab invite");
        String[] parts=invite.split("\\.");
        byte[] pin=IN.decode(parts[1]), token=IN.decode(parts[2]);
        if(pin.length!=PIN || token.length!=TOKEN || !OUT.encodeToString(pin).equals(parts[1]) ||
           !OUT.encodeToString(token).equals(parts[2]))throw new IllegalArgumentException("Malformed lab invite");
        return new byte[][]{pin,token};
    }
    public static long guest(String invite, InputStream in,OutputStream out,Closeable socket,boolean async,android.content.Context fixture) throws Exception {
        byte[][] data=decode(invite);
        try{
            byte[] expected=data[0];
            SSLContext ctx=SSLContext.getInstance("TLS");
            ctx.init(null,new TrustManager[]{new X509TrustManager(){
                public X509Certificate[] getAcceptedIssuers(){return new X509Certificate[0];}
                public void checkClientTrusted(X509Certificate[] chain,String type)throws CertificateException {
                    throw new CertificateException("Not a TLS client cert");
                }
                public void checkServerTrusted(X509Certificate[] chain,String type)throws CertificateException {
                    try{
                        if(chain==null || chain.length==0 || !MessageDigest.isEqual(expected,sha(chain[0])))
                            throw new CertificateException("Exact pin mismatch");
                    }catch(GeneralSecurityException e){throw new CertificateException("TLS peer unverifiable",e);}
                }
            }},null);
            SSLEngine engine=ctx.createSSLEngine();engine.setUseClientMode(true);
            try(StreamTlsLab channel=new StreamTlsLab(engine,in,out,socket)){
                channel.handshake();
                channel.guest(data[1]);
                if(fixture!=null)return ClassicNativePlayer.play(fixture,channel,false);
                if(async)return ClassicAsyncTranscript.exchange(channel,false);
                ClassicSerialTranscript.guest(channel,7,1);
                channel.expectEnd();
                return -1;
            }
        }finally{Arrays.fill(data[1],(byte)0);}
    }
    private ClassicAndroidTls(){}
}
