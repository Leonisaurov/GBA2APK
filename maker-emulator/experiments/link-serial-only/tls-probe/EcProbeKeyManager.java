package com.gitsnup.mgbaandroid;
import java.net.Socket;
import java.security.Principal;
import java.security.PrivateKey;
import java.security.cert.X509Certificate;
import javax.net.ssl.SSLEngine;
import javax.net.ssl.X509ExtendedKeyManager;

/** Exact EC identity only for the TLS provider probe. */
final class EcProbeKeyManager extends X509ExtendedKeyManager {
    private final String alias;
    private final PrivateKey key;
    private final X509Certificate cert;
    EcProbeKeyManager(String alias,PrivateKey key,X509Certificate cert){
        this.alias=alias;this.key=key;this.cert=cert;
    }
    @Override public String[] getClientAliases(String t,Principal[] i){return null;}
    @Override public String chooseClientAlias(String[] t,Principal[] i,Socket s){return null;}
    @Override public String[] getServerAliases(String t,Principal[] i){
        return "EC".equals(t)?new String[]{alias}:null;
    }
    @Override public String chooseServerAlias(String t,Principal[] i,Socket s){return "EC".equals(t)?alias:null;}
    @Override public String chooseEngineServerAlias(String t,Principal[] i,SSLEngine s){return "EC".equals(t)?alias:null;}
    @Override public X509Certificate[] getCertificateChain(String a){return alias.equals(a)?new X509Certificate[]{cert}:null;}
    @Override public PrivateKey getPrivateKey(String a){return alias.equals(a)?key:null;}
}
