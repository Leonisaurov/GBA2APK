package com.gitsnup.mgbaandroid;

import java.io.FileInputStream;
import java.lang.reflect.Constructor;
import java.net.InetAddress;
import java.security.InvalidKeyException;
import java.security.KeyStore;
import java.security.PrivateKey;
import java.security.cert.CertificateExpiredException;
import java.security.cert.X509Certificate;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import javax.net.ssl.KeyManager;
import javax.net.ssl.SSLHandshakeException;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.X509ExtendedKeyManager;

/** Host control of the exact Android alias policy with an exportable JVM key. */
public final class LinkLabTlsTraceTest {
    private static void check(boolean result) {
        if (!result) throw new AssertionError("Link TLS trace control");
    }
    public static void main(String[] args) throws Exception {
        SSLHandshakeException unknown=new SSLHandshakeException("sentinel-do-not-log");
        check(LinkLabTlsTrace.failure(false,unknown).equals("GUEST_FAILURE_HANDSHAKE"));
        SSLHandshakeException noCert=new SSLHandshakeException("NO_CERTIFICATE_SET sentinel");
        check(LinkLabTlsTrace.failure(true,noCert).equals("HOST_FAILURE_NO_CERT"));
        unknown.initCause(new InvalidKeyException("sentinel-do-not-log"));
        check(LinkLabTlsTrace.failure(true,unknown).equals("HOST_FAILURE_KEY"));
        check(LinkLabTlsTrace.failure(false,new CertificateExpiredException("private"))
            .equals("GUEST_FAILURE_CERT_EXPIRED"));

        KeyStore ks=KeyStore.getInstance("PKCS12");
        char[] pass="test-lab-password".toCharArray();
        try(FileInputStream in=new FileInputStream(args[0])){ks.load(in,pass);}
        X509Certificate cert=(X509Certificate)ks.getCertificate("synthetic");
        PrivateKey key=(PrivateKey)ks.getKey("synthetic",pass);
        Class<?> type=Class.forName("com.gitsnup.mgbaandroid.DirectLanKeys$HostKey");
        Constructor<?> constructor=type.getDeclaredConstructor(String.class,PrivateKey.class,X509Certificate.class);
        constructor.setAccessible(true);
        X509ExtendedKeyManager manager=(X509ExtendedKeyManager)constructor.newInstance("synthetic",key,cert);
        check("synthetic".equals(manager.chooseServerAlias("RSA",null,null)));
        check(manager.chooseServerAlias("RSASSA-PSS",null,null)==null);
        InetAddress ip=InetAddress.getByAddress(new byte[]{127,0,0,1});
        AtomicInteger approvals=new AtomicInteger();
        for(boolean wrongPin:new boolean[]{false,true}){
            try(DirectLanTls.Host server=new DirectLanTls.Host(ip,new KeyManager[]{manager},cert,true)){
                FutureTask<Boolean> peer=new FutureTask<>(()->{
                    try(SSLSocket socket=server.accept(()->{approvals.incrementAndGet();return true;})){
                        return socket.getSession().isValid();
                    }catch(java.io.IOException rejected){return false;}
                });
                Thread thread=new Thread(peer,"tls-test-host");
                thread.setDaemon(true);
                thread.start();
                String[] parts=server.invite.encode().split(":");
                if(wrongPin)parts[3]="AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
                DirectLanTls.Invite invitation=DirectLanTls.parse(String.join(":",parts),true);
                try(SSLSocket client=DirectLanTls.join(invitation)){
                    check(!wrongPin && client.getSession().isValid());
                    check("TLSv1.3".equals(client.getSession().getProtocol()) ||
                          "TLSv1.2".equals(client.getSession().getProtocol()));
                    check(peer.get(10,TimeUnit.SECONDS));
                }catch(SSLHandshakeException rejected){
                    check(wrongPin && LinkLabTlsTrace.failure(false,rejected).equals("GUEST_FAILURE_CERT"));
                    check(!peer.get(10,TimeUnit.SECONDS));
                }
            }
        }
        check(approvals.get()==1);
        System.out.println("PASS exact Android alias policy with JVM key: TLS accepted exact pin and rejected wrong pin before approval");
    }
}
