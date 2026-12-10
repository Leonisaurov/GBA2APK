package com.gitsnup.mgbaandroid;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.SecureRandom;
import java.security.Signature;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import javax.security.auth.x500.X500Principal;

/** In-memory, one-test RSA self-signed cert; no private key serialization. */
final class LinkTlsProbeCertificate {
    private static byte[] packet(int tag,byte[]... pieces){
        ByteArrayOutputStream out=new ByteArrayOutputStream();
        int n=0;
        for(byte[] p:pieces)n+=p.length;
        out.write(tag);
        if(n<128)out.write(n);
        else if(n<256){out.write(129);out.write(n);}
        else {out.write(130);out.write(n>>8);out.write(n);}
        for(byte[] p:pieces)out.write(p,0,p.length);
        return out.toByteArray();
    }
    private static byte[] time(long ms){
        SimpleDateFormat f=new SimpleDateFormat("yyMMddHHmmss'Z'",Locale.ROOT);
        f.setTimeZone(TimeZone.getTimeZone("UTC"));
        return packet(23,f.format(new Date(ms)).getBytes(StandardCharsets.US_ASCII));
    }
    static X509Certificate create(KeyPair pair) throws Exception {
        byte[] sha256WithRsa={0x30,0x0d,6,9,0x2a,(byte)0x86,0x48,(byte)0x86,(byte)0xf7,0x0d,1,1,0x0b,5,0};
        byte[] sha256WithEcdsa={0x30,0x0a,6,8,0x2a,(byte)0x86,0x48,(byte)0xce,0x3d,4,3,2};
        boolean ec="EC".equals(pair.getPublic().getAlgorithm());
        byte[] signatureId=ec?sha256WithEcdsa:sha256WithRsa;
        long now=System.currentTimeMillis();
        byte[] name=new X500Principal("CN=Link TLS Probe").getEncoded();
        byte[] serial=new BigInteger(128,new SecureRandom()).setBit(128).toByteArray();
        byte[] tbs=packet(48,packet(160,packet(2,new byte[]{2})),packet(2,serial),signatureId,name,
                           packet(48,time(now-60000),time(now+600000)),name,pair.getPublic().getEncoded());
        Signature s=Signature.getInstance(ec?"SHA256withECDSA":"SHA256withRSA");
        s.initSign(pair.getPrivate());s.update(tbs);
        byte[] cert=packet(48,tbs,signatureId,packet(3,new byte[]{0},s.sign()));
        return (X509Certificate)CertificateFactory.getInstance("X.509")
            .generateCertificate(new ByteArrayInputStream(cert));
    }
}
