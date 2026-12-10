package com.gitsnup.mgbaandroid;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import java.io.Closeable;
import java.math.BigInteger;
import java.net.Socket;
import java.security.*;
import java.security.cert.X509Certificate;
import java.util.Date;
import java.util.UUID;
import javax.net.ssl.*;
import javax.security.auth.x500.X500Principal;

/** One transient Android-keystore identity for the LAN invitation. */
final class DirectLanKeys implements Closeable {
    private static final String STORE="AndroidKeyStore",PREFIX="maker-link-";
    final KeyManager[] managers;
    final X509Certificate certificate;
    private final KeyStore store;
    private final String alias;

    private DirectLanKeys(KeyStore store,String alias,PrivateKey key,X509Certificate certificate){
        this.store=store;this.alias=alias;this.certificate=certificate;
        managers=new KeyManager[]{new HostKey(alias,key,certificate)};
    }
    static DirectLanKeys create() throws Exception {
        KeyStore store=KeyStore.getInstance(STORE);store.load(null);
        final String alias=PREFIX+UUID.randomUUID();
        boolean ready=false;
        try{
            KeyPairGenerator gen=KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_RSA,STORE);
            long now=System.currentTimeMillis();
            gen.initialize(new KeyGenParameterSpec.Builder(alias,KeyProperties.PURPOSE_SIGN|KeyProperties.PURPOSE_VERIFY)
                .setKeySize(2048)
                .setSignaturePaddings(KeyProperties.SIGNATURE_PADDING_RSA_PKCS1,KeyProperties.SIGNATURE_PADDING_RSA_PSS)
                .setDigests(KeyProperties.DIGEST_SHA256,KeyProperties.DIGEST_SHA384,KeyProperties.DIGEST_SHA512)
                .setCertificateSubject(new X500Principal("CN=GBA Link Local"))
                .setCertificateSerialNumber(new BigInteger(120,new SecureRandom()).setBit(120))
                .setCertificateNotBefore(new Date(now-60000)).setCertificateNotAfter(new Date(now+86400000)).build());
            KeyPair pair=gen.generateKeyPair();
            X509Certificate cert=(X509Certificate)store.getCertificate(alias);
            if(cert==null)throw new KeyStoreException("No se creó la identidad de Link");
            ready=true;
            return new DirectLanKeys(store,alias,pair.getPrivate(),cert);
        }finally{if(!ready)try{store.deleteEntry(alias);}catch(KeyStoreException ignored){}}
    }
    @Override public void close(){try{store.deleteEntry(alias);}catch(KeyStoreException ignored){}}
    private static final class HostKey extends X509ExtendedKeyManager {
        final String alias;final PrivateKey key;final X509Certificate cert;
        HostKey(String alias,PrivateKey key,X509Certificate cert){this.alias=alias;this.key=key;this.cert=cert;}
        @Override public String[] getClientAliases(String t,Principal[] i){return null;}
        @Override public String chooseClientAlias(String[] t,Principal[] i,Socket socket){return null;}
        @Override public String[] getServerAliases(String t,Principal[] i){
            return "RSA".equals(t)?new String[]{alias}:null;
        }
        @Override public String chooseServerAlias(String t,Principal[] i,Socket socket){
            return "RSA".equals(t)?alias:null;
        }
        @Override public String chooseEngineServerAlias(String t,Principal[] i,SSLEngine engine){
            return "RSA".equals(t)?alias:null;
        }
        @Override public X509Certificate[] getCertificateChain(String a){return alias.equals(a)?new X509Certificate[]{cert}:null;}
        @Override public PrivateKey getPrivateKey(String a){return alias.equals(a)?key:null;}
    }
}
