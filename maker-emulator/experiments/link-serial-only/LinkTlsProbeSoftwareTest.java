package com.gitsnup.mgbaandroid;

import java.net.InetAddress;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.PrivateKey;
import java.security.cert.X509Certificate;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import javax.net.ssl.KeyManager;
import javax.net.ssl.SSLHandshakeException;
import javax.net.ssl.SSLSocket;

public final class LinkTlsProbeSoftwareTest {
    static String protocol="TLSv1.2";
    private static void check(boolean v){if(!v)throw new AssertionError("TLS probe software control");}

    public static void main(String[] args)throws Exception{
        for(boolean ec:new boolean[]{false,true})test(ec);
    }

    private static void test(boolean ec)throws Exception{
        KeyPairGenerator generator=KeyPairGenerator.getInstance(ec?"EC":"RSA");
        if(ec)generator.initialize(new java.security.spec.ECGenParameterSpec("secp256r1"));
        else generator.initialize(2048);
        KeyPair pair=generator.generateKeyPair();
        X509Certificate cert=LinkTlsProbeCertificate.create(pair);
        cert.checkValidity();cert.verify(pair.getPublic());
        java.lang.reflect.Constructor<?> constructor=Class.forName("com.gitsnup.mgbaandroid.DirectLanKeys$HostKey")
            .getDeclaredConstructor(String.class,PrivateKey.class,X509Certificate.class);
        constructor.setAccessible(true);
        javax.net.ssl.X509ExtendedKeyManager identity=(javax.net.ssl.X509ExtendedKeyManager)
            constructor.newInstance("jvm-control",pair.getPrivate(),cert);
        String right=ec?"EC":"RSA", wrong=ec?"RSA":"EC";
        check(identity.chooseServerAlias(right,null,null).equals("jvm-control"));
        check(identity.chooseServerAlias(wrong,null,null)==null);
        check(identity.getPrivateKey("unrelated-alias")==null&&identity.getCertificateChain("unrelated-alias")==null);
        check(identity.chooseClientAlias(new String[]{right},null,null)==null);
        KeyPairGenerator opposite=KeyPairGenerator.getInstance(wrong);
        if(ec)opposite.initialize(2048); else opposite.initialize(new java.security.spec.ECGenParameterSpec("secp256r1"));
        try{
            constructor.newInstance("invalid",opposite.generateKeyPair().getPrivate(),cert);
            throw new AssertionError("mismatched public/private algorithm accepted");
        }catch(java.lang.reflect.InvocationTargetException e){
            check(e.getCause() instanceof IllegalArgumentException);
        }
        KeyManager mgr=identity;
        InetAddress loop=InetAddress.getByAddress(new byte[]{127,0,0,1});
        for(String p:new String[]{"TLSv1.2","TLSv1.3"}){
            protocol=p;
            AtomicInteger approvals=new AtomicInteger();
            for(boolean wrongPin:new boolean[]{false,true}){
                try(DirectLanTls.Host host=new DirectLanTls.Host(loop,new KeyManager[]{mgr},cert,true)){
                    FutureTask<Boolean> peer=new FutureTask<>(()->{
                        try(SSLSocket accepted=host.accept(()->{approvals.incrementAndGet();return true;})){
                            return p.equals(accepted.getSession().getProtocol());
                        }catch(java.io.IOException rejected){return false;}
                    });
                    Thread t=new Thread(peer,"provider-jvm-control");t.setDaemon(true);t.start();
                    String[] bits=host.invite.encode().split(":");
                    if(wrongPin)bits[3]="AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
                    try(SSLSocket client=DirectLanTls.join(DirectLanTls.parse(String.join(":",bits),true))){
                        check(!wrongPin&&p.equals(client.getSession().getProtocol()));
                        check(peer.get(10,TimeUnit.SECONDS));
                    }catch(SSLHandshakeException rejection){
                        check(wrongPin&&"GUEST_FAILURE_CERT".equals(LinkLabTlsTrace.failure(false,rejection)));
                        check(!peer.get(10,TimeUnit.SECONDS));
                    }
                }
            }
            check(approvals.get()==1);
            System.out.println("PASS JVM software "+(ec?"EC P-256 ":"RSA ")+p+" exact pin and wrong-pin refusal before approval");
        }
    }
}
