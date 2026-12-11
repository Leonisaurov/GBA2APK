package app.gbamaker.maker;

import com.android.apksig.ApkSigner;
import com.android.apksig.ApkVerifier;
import java.io.*;
import java.nio.file.*;
import java.security.*;
import java.security.cert.X509Certificate;
import java.util.*;
import java.util.zip.ZipFile;

/** Builds an isolated Android gate APK from a freshly authored test fixture. */
public final class LinkFixtureApk {
    public static void main(String[] args) throws Exception {
        if(args.length!=4)throw new IllegalArgumentException("template synthetic-fixture temporary-keystore output");
        Path fixture=Paths.get(args[1]);
        long size=Files.size(fixture);
        if(size<192||size>32768)throw new IOException("Unexpected synthetic fixture size");
        byte[] data=Files.readAllBytes(fixture);
        if(data.length!=size)throw new IOException("Fixture changed during packaging");
        String pkg=PackageId.forDigest(MessageDigest.getInstance("SHA-256").digest(data));
        KeyStore store=KeyStore.getInstance("PKCS12");
        String qaPass=System.getenv("MAKER_LINK_STABLE_QA_PASSWORD");
        char[] pass=(qaPass==null?"LocalQATestOnly":qaPass).toCharArray();
        try(InputStream i=Files.newInputStream(Paths.get(args[2]))){store.load(i,pass);}
        File out=new File(args[3]),temp=File.createTempFile("link-fixture-", ".apk",out.getParentFile());
        try {
            try(InputStream t=new FileInputStream(args[0]);InputStream r=new ByteArrayInputStream(data);
                OutputStream o=new FileOutputStream(temp)){
                TemplateApk.materialize(t,r,o,manifest->PackageId.replace(manifest,pkg));
            }
            X509Certificate certificate=(X509Certificate)store.getCertificate("fixture");
            ApkSigner.SignerConfig cfg=new ApkSigner.SignerConfig.Builder("lab",(PrivateKey)store.getKey("fixture",pass),
                Collections.singletonList(certificate)).build();
            new ApkSigner.Builder(Collections.singletonList(cfg)).setInputApk(temp).setOutputApk(out).setMinSdkVersion(26)
                .setV1SigningEnabled(false).setV2SigningEnabled(true).setV3SigningEnabled(false).build().sign();
            ApkVerifier.Result result=new ApkVerifier.Builder(out).setMinCheckedPlatformVersion(26).build().verify();
            if(!result.isVerified()||!result.isVerifiedUsingV2Scheme()||
               !certificate.equals(result.getSignerCertificates().get(0)))throw new IOException("Lab signature did not verify");
            try(ZipFile zip=new ZipFile(out)){
                if(zip.getEntry("lib/x86_64/libmain.so")==null)throw new IOException("x86_64 player is missing");
                try(InputStream rom=zip.getInputStream(zip.getEntry(TemplateApk.ROM_ENTRY))){
                    byte[] got=new byte[data.length];
                    new DataInputStream(rom).readFully(got);
                    if(rom.read()!=-1||!Arrays.equals(got,data))throw new IOException("Wrong fixture payload");
                }
            }
            System.out.println(pkg);
        } finally {
            Files.deleteIfExists(temp.toPath());
            Arrays.fill(pass,'\0');
        }
    }
}
