package app.gbamaker.maker;

import com.android.apksig.ApkSigner;
import com.android.apksig.ApkVerifier;
import java.io.*;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.file.Files;
import java.security.*;
import java.security.cert.X509Certificate;
import java.util.*;
import java.util.zip.ZipFile;

// Authored smoke ROM: resets to a local self-loop. It does not contain game assets or a BIOS.
public final class MakeFixture {
    public static void main(String[] args) throws Exception {
        final File template=new File(args[0]), folder=new File(args[1]);
        KeyStore store=KeyStore.getInstance("PKCS12");
        char[] pwd=System.getenv("MAKER_KEY_PASS").toCharArray();
        try(InputStream key=new FileInputStream(args[2])){store.load(key,pwd);}
        PrivateKey secret=(PrivateKey)store.getKey("maker",pwd);
        X509Certificate cert=(X509Certificate)store.getCertificate("maker");
        if(!folder.exists()&&!folder.mkdirs())throw new IOException();
        String first=null;
        for(int i=0;i<3;i++){
            byte[] rom=new byte[512];
            ByteBuffer b=ByteBuffer.wrap(rom).order(ByteOrder.LITTLE_ENDIAN);
            b.putInt(0,0xea00002e); b.put(0xb2,(byte)0x96); b.putInt(0xc0,0xeafffffe);
            b.put(0xa0,(byte)(i==2?'B':'A'));
            byte checksum=0;
            for(int j=0xa0;j<=0xbc;j++)checksum-=rom[j];
            rom[0xbd]=(byte)(checksum-0x19);
            String id=PackageId.forDigest(MessageDigest.getInstance("SHA-256").digest(rom));
            if(i==0)first=id;
            else if((i==1)!=id.equals(first))throw new AssertionError("package ID not stable/unique");
            File unsigned=File.createTempFile("unsigned-",".apk",folder);
            try(InputStream t=new FileInputStream(template);InputStream r=new ByteArrayInputStream(rom);OutputStream o=new FileOutputStream(unsigned)){
                TemplateApk.materialize(t,r,o,m->PackageId.replace(m,id));
            }
            File apk=new File(folder,"fixture-"+i+".apk");
            ApkSigner.SignerConfig cfg=new ApkSigner.SignerConfig.Builder("fixture",secret,Collections.singletonList(cert)).build();
            new ApkSigner.Builder(Collections.singletonList(cfg)).setMinSdkVersion(26)
                .setV1SigningEnabled(false).setV2SigningEnabled(true).setV3SigningEnabled(false)
                .setInputApk(unsigned).setOutputApk(apk).build().sign();
            ApkVerifier.Result check=new ApkVerifier.Builder(apk).setMinCheckedPlatformVersion(26).build().verify();
            if(!check.isVerified()||!check.isVerifiedUsingV2Scheme()||
               !check.getSignerCertificates().get(0).equals(cert))throw new AssertionError("bad fixture signature: "+check.getErrors());
            try(ZipFile zip=new ZipFile(apk);InputStream asset=zip.getInputStream(zip.getEntry("assets/game.gba"))){
                byte[] data=new byte[512];
                new DataInputStream(asset).readFully(data);
                if(asset.read()!=-1||!Arrays.equals(data,rom)||
                   zip.getEntry("lib/arm64-v8a/libmain.so")==null)throw new AssertionError("bad fixture payload");
            }
            Files.delete(unsigned.toPath());
            System.out.println(apk+" "+id);
        }
    }
}
