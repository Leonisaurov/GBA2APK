package com.gitsnup.mgbaandroid;

import android.app.Activity;
import android.app.Instrumentation;
import android.os.Bundle;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import java.math.BigInteger;
import java.net.InetAddress;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.KeyStore;
import java.security.PrivateKey;
import java.security.SecureRandom;
import java.security.Signature;
import java.security.spec.ECGenParameterSpec;
import java.security.cert.X509Certificate;
import java.util.Arrays;
import java.util.Date;
import java.util.UUID;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import javax.crypto.Cipher;
import javax.net.ssl.KeyManager;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.X509ExtendedKeyManager;
import javax.security.auth.x500.X500Principal;

/** Standalone loopback instrumentation, never installed by Maker or Player. */
public final class LinkTlsProviderInstrumentation extends Instrumentation {
    private static String protocol="TLSv1.3";
    static String protocolForProbe(){return protocol;}

    @Override public void onCreate(Bundle args){super.onCreate(args);start();}

    private static final class Identity implements AutoCloseable {
        final KeyManager[] managers;
        final X509Certificate cert;
        final Runnable clean;
        final String androidAlias;
        Identity(KeyManager[] m,X509Certificate c,Runnable clean){this(m,c,clean,null);}
        Identity(KeyManager[] m,X509Certificate c,Runnable clean,String alias){
            managers=m;cert=c;this.clean=clean;androidAlias=alias;
        }
        @Override public void close(){clean.run();}
        PrivateKey key(){
            X509ExtendedKeyManager m=(X509ExtendedKeyManager)managers[0];
            return m.getPrivateKey(m.getServerAliases(cert.getPublicKey().getAlgorithm(),null)[0]);
        }
    }

    private static Identity identity(int variant) throws Exception {
        if(variant==0){
            DirectLanKeys production=DirectLanKeys.create();
            X509ExtendedKeyManager manager=(X509ExtendedKeyManager)production.managers[0];
            return new Identity(production.managers,production.certificate,production::close,
                                manager.getServerAliases("EC",null)[0]);
        }
        String alias="lab-tls-"+UUID.randomUUID();
        if(variant==1){
            KeyPairGenerator g=KeyPairGenerator.getInstance("RSA");g.initialize(2048);
            KeyPair pair=g.generateKeyPair();
            X509Certificate cert=LinkTlsProbeCertificate.create(pair);
            return new Identity(new KeyManager[]{policy(alias,pair.getPrivate(),cert)},cert,()->{});
        }
        if(variant>=5)return ecIdentity(alias,variant==6);
        KeyStore ks=KeyStore.getInstance("AndroidKeyStore");ks.load(null);
        boolean ready=false;
        try{
            long now=System.currentTimeMillis();
            KeyGenParameterSpec.Builder spec=new KeyGenParameterSpec.Builder(alias,KeyProperties.PURPOSE_SIGN|
                KeyProperties.PURPOSE_VERIFY).setKeySize(2048)
                .setSignaturePaddings(KeyProperties.SIGNATURE_PADDING_RSA_PKCS1,KeyProperties.SIGNATURE_PADDING_RSA_PSS)
                .setDigests(variant==4?new String[]{KeyProperties.DIGEST_SHA256,KeyProperties.DIGEST_SHA384,
                    KeyProperties.DIGEST_SHA512}:new String[]{KeyProperties.DIGEST_SHA256,
                    KeyProperties.DIGEST_SHA384,KeyProperties.DIGEST_SHA512,KeyProperties.DIGEST_NONE})
                .setCertificateSubject(new X500Principal("CN=Link TLS Probe"))
                .setCertificateSerialNumber(new BigInteger(120,new SecureRandom()).setBit(120))
                .setCertificateNotBefore(new Date(now-60000)).setCertificateNotAfter(new Date(now+600000));
            if(variant==3||variant==4)spec.setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE);
            KeyPairGenerator g=KeyPairGenerator.getInstance("RSA","AndroidKeyStore");
            g.initialize(spec.build());
            KeyPair pair=g.generateKeyPair();
            X509Certificate cert=(X509Certificate)ks.getCertificate(alias);
            Identity result=new Identity(new KeyManager[]{policy(alias,pair.getPrivate(),cert)},cert,()->remove(ks,alias));
            ready=true;
            return result;
        }finally{if(!ready)remove(ks,alias);}
    }

    private static Identity ecIdentity(String alias,boolean rawSign) throws Exception{
        KeyStore ks=KeyStore.getInstance("AndroidKeyStore");ks.load(null);
        boolean ready=false;
        try{
            long now=System.currentTimeMillis();
            String[] digests=rawSign?new String[]{KeyProperties.DIGEST_SHA256,KeyProperties.DIGEST_NONE}:
                new String[]{KeyProperties.DIGEST_SHA256};
            KeyGenParameterSpec spec=new KeyGenParameterSpec.Builder(alias,KeyProperties.PURPOSE_SIGN|
                KeyProperties.PURPOSE_VERIFY).setAlgorithmParameterSpec(new ECGenParameterSpec("secp256r1"))
                .setDigests(digests).setCertificateSubject(new X500Principal("CN=Link TLS EC Probe"))
                .setCertificateSerialNumber(new BigInteger(120,new SecureRandom()).setBit(120))
                .setCertificateNotBefore(new Date(now-60000)).setCertificateNotAfter(new Date(now+600000)).build();
            KeyPairGenerator g=KeyPairGenerator.getInstance("EC","AndroidKeyStore");g.initialize(spec);
            KeyPair pair=g.generateKeyPair();
            X509Certificate cert=(X509Certificate)ks.getCertificate(alias);
            Identity result=new Identity(new KeyManager[]{new EcProbeKeyManager(alias,pair.getPrivate(),cert)},cert,
                                         ()->remove(ks,alias));
            ready=true;
            return result;
        }finally{if(!ready)remove(ks,alias);}
    }

    private static String rawEc(Identity id){
        final byte[] input=new byte[32];
        input[31]=1;
        byte[] signature=null;
        try{
            Signature op=Signature.getInstance("NONEwithECDSA");
            op.initSign(id.key());op.update(input);signature=op.sign();
            Signature check=Signature.getInstance("NONEwithECDSA");
            check.initVerify(id.cert);check.update(input);
            return check.verify(signature)?"OK":"UNEXPECTED";
        }catch(Exception failure){
            return LinkLabTlsTrace.failure(true,failure);
        }finally{
            Arrays.fill(input,(byte)0);
            if(signature!=null)Arrays.fill(signature,(byte)0);
        }
    }

    private static void remove(KeyStore store,String alias){try{store.deleteEntry(alias);}catch(Exception ignored){}}
    private static KeyManager policy(String alias,PrivateKey key,X509Certificate cert) throws Exception{
        Class<?> type=Class.forName("com.gitsnup.mgbaandroid.DirectLanKeys$HostKey");
        java.lang.reflect.Constructor<?> ctor=type.getDeclaredConstructor(String.class,PrivateKey.class,X509Certificate.class);
        ctor.setAccessible(true);
        return (KeyManager)ctor.newInstance(alias,key,cert);
    }

    private static String crypto(PrivateKey key,String padding){
        byte[] in=new byte[32],out=null;
        in[31]=1;
        try{
            Cipher cipher=Cipher.getInstance("RSA/ECB/"+padding);
            cipher.init(Cipher.ENCRYPT_MODE,key);
            out=cipher.doFinal(in);
            return out.length==256?"OK":"UNEXPECTED";
        }catch(Exception failure){
            return LinkLabTlsTrace.failure(true,failure);
        }finally{
            Arrays.fill(in,(byte)0);
            if(out!=null)Arrays.fill(out,(byte)0);
        }
    }

    private static String pair(Identity id,int refusal) throws Exception{
        InetAddress loop=InetAddress.getByAddress(new byte[]{127,0,0,1});
        AtomicBoolean approved=new AtomicBoolean(false);
        try(DirectLanTls.Host host=new DirectLanTls.Host(loop,id.managers,id.cert,true)){
            FutureTask<String> accepting=new FutureTask<>(()->{
                try(SSLSocket socket=host.accept(()->{approved.set(true);return refusal!=2;})){
                    return protocol.equals(socket.getSession().getProtocol())?"OK":"PROTOCOL_MISMATCH";
                }catch(Exception e){return LinkLabTlsTrace.failure(true,e);}
            });
            Thread worker=new Thread(accepting,"LinkTlsProbeLoopback");worker.setDaemon(true);worker.start();
            String original=host.invite.encode();
            if(refusal==1){
                String[] items=original.split(":");
                items[3]="AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
                original=String.join(":",items);
            }
            String guest;
            try(SSLSocket socket=DirectLanTls.join(DirectLanTls.parse(original,true))){
                guest=protocol.equals(socket.getSession().getProtocol())?"OK":"PROTOCOL_MISMATCH";
            }catch(Exception e){guest=LinkLabTlsTrace.failure(false,e);}
            String server=accepting.get(10,TimeUnit.SECONDS);
            if(refusal==1){
                if(approved.get()||guest.equals("OK"))return "WRONG_PIN_ACCEPTED";
                return guest.equals("GUEST_FAILURE_CERT")?"PIN_REJECTED":guest;
            }
            if(refusal==2){
                return approved.get()&&!guest.equals("OK")&&!server.equals("OK")?"APPROVAL_REJECTED":server+"_"+guest;
            }
            return guest.equals("OK")&&server.equals("OK")&&approved.get()?"OK":server+"_"+guest;
        }
    }

    @Override public void onStart(){
        Bundle results=new Bundle();
        boolean valid=true;
        String[] names={"PRODUCTION","SOFTWARE","DIGEST_NONE","SIGN_RAW_PADDING","RAW_PADDING_ONLY",
                        "EC_P256_SHA256","EC_P256_RAW_SIGN"};
        if(!"app.gbamaker.linklabtls".equals(getTargetContext().getPackageName())){
            finish(Activity.RESULT_CANCELED,results);
            return;
        }
        java.util.List<String> supported;
        try{
            supported=Arrays.asList(SSLContext.getDefault().getSupportedSSLParameters().getProtocols());
        }catch(Exception failure){finish(Activity.RESULT_CANCELED,results);return;}
        for(int variant=0;variant<names.length;variant++){
            String label=names[variant];
            String originalAlias=null;
            try(Identity id=identity(variant)){
                originalAlias=id.androidAlias;
                if(variant==0){
                    boolean opaque="EC".equals(id.key().getAlgorithm())&&id.key().getFormat()==null;
                    results.putString("PRODUCTION_OPAQUE_EC",opaque?"OK":"INVALID_KEY");
                    valid&=opaque;
                }
                if("EC".equals(id.cert.getPublicKey().getAlgorithm())){
                    results.putString(label+"_RAW_SIGN",rawEc(id));
                }else{
                    results.putString(label+"_PKCS1_CIPHER",crypto(id.key(),"PKCS1Padding"));
                    results.putString(label+"_RAW_CIPHER",crypto(id.key(),"NoPadding"));
                }
                for(String version:new String[]{"TLSv1.2","TLSv1.3"}){
                    protocol=version;
                    String tag=label+(version.endsWith("2")?"_TLS12":"_TLS13");
                    if(!supported.contains(version)){
                        results.putString(tag,"PLATFORM_UNSUPPORTED");
                        if(version.endsWith("2"))valid=false;
                        continue;
                    }
                    String exact=pair(id,0);
                    results.putString(tag,exact);
                    if(variant<=1&&!exact.equals("OK"))valid=false;
                    if(exact.equals("OK")){
                        String negative=pair(id,1);
                        results.putString(tag+"_BAD_PIN",negative);
                        valid&="PIN_REJECTED".equals(negative);
                        if(variant==0){
                            String rejected=pair(id,2);
                            results.putString(tag+"_REJECT_APPROVAL",rejected);
                            valid&="APPROVAL_REJECTED".equals(rejected);
                        }
                    }
                }
            }catch(Exception failure){
                results.putString(label+"_SETUP",LinkLabTlsTrace.failure(true,failure));
                if(variant<=1)valid=false;
            }finally{
                if(variant==0&&originalAlias!=null){
                    try{
                        KeyStore store=KeyStore.getInstance("AndroidKeyStore");store.load(null);
                        boolean removed=!store.containsAlias(originalAlias);
                        valid&=removed;
                        results.putString("PRODUCTION_ALIAS_REMOVED",removed?"OK":"STILL_PRESENT");
                    }catch(Exception e){valid=false;results.putString("PRODUCTION_ALIAS_REMOVED","UNVERIFIED");}
                }
            }
        }
        finish(valid?Activity.RESULT_OK:Activity.RESULT_CANCELED,results);
    }
}
