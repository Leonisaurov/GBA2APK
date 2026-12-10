package com.gba2apk.coop;

import app.gbamaker.maker.BpsPatch;
import java.io.*;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.*;
import java.security.spec.ECGenParameterSpec;
import java.util.Arrays;
import java.util.zip.CRC32;

public final class CoopProfileTest {
    static final byte[] DOMAIN="GBA2APK/COOP-PROFILE/V1\0".getBytes(StandardCharsets.US_ASCII);
    static int n;
    static void check(boolean b,String msg){if(!b)throw new AssertionError(msg);n++;}
    interface Run { void call()throws Exception; }
    static void invalid(Run r)throws Exception{
        try{r.call();throw new AssertionError("unexpectedly accepted");}
        catch(IOException|GeneralSecurityException expected){n++;}
    }
    static byte[] digest(byte[] b)throws Exception{return MessageDigest.getInstance("SHA-256").digest(b);}
    static long crc(byte[] b){CRC32 c=new CRC32();c.update(b);return c.getValue();}
    static void le(ByteArrayOutputStream o,long n){for(int i=0;i<4;i++)o.write((int)(n>>(8*i))&255);}
    static void write(ByteArrayOutputStream o,byte[] b){o.write(b,0,b.length);}
    static void vl(ByteArrayOutputStream o,int v){
        while(v>=128){o.write(v&127);v=(v>>>7)-1;}o.write(v|128);
    }
    static final class Cart {
        final byte[] base=new byte[193],out=new byte[197];
        Cart(){for(int i=0;i<base.length;i++)base[i]=(byte)(i*93);for(int i=0;i<out.length;i++)out[i]=(byte)(i*31+71);}
        byte[] head(){
            ByteArrayOutputStream b=new ByteArrayOutputStream();
            write(b,new byte[]{'B','P','S','1'});vl(b,base.length);vl(b,out.length);return b.toByteArray();
        }
        byte[] body(boolean other){
            ByteArrayOutputStream b=new ByteArrayOutputStream();
            if(other){vl(b,1);b.write(out[0]);vl(b,((out.length-2)<<2)|1);b.write(out,1,out.length-1);}
            else{vl(b,((out.length-1)<<2)|1);write(b,out);}
            le(b,crc(base));le(b,crc(out));return b.toByteArray();
        }
        byte[] bps(byte[] meta,boolean other){
            ByteArrayOutputStream b=new ByteArrayOutputStream();
            write(b,head());vl(b,meta.length);write(b,meta);write(b,body(other));le(b,crc(b.toByteArray()));
            return b.toByteArray();
        }
        byte[] payload()throws Exception{
            MessageDigest canonical=MessageDigest.getInstance("SHA-256");
            canonical.update(head());canonical.update(body(false));
            return ByteBuffer.allocate(112).put(new byte[]{'G','C','P','R',1,4,0,0})
                .putInt(base.length).putInt(out.length).put(digest(base)).put(canonical.digest()).put(digest(out)).array();
        }
    }
    static KeyPair key(String name)throws Exception{
        KeyPairGenerator k=KeyPairGenerator.getInstance("EC");k.initialize(new ECGenParameterSpec(name));return k.generateKeyPair();
    }
    static byte[] sign(KeyPair k,byte[] payload)throws Exception{
        Signature e=Signature.getInstance("SHA256withECDSA");e.initSign(k.getPrivate());
        e.update(DOMAIN);e.update(payload);byte[] der=e.sign();
        return ByteBuffer.allocate(payload.length+1+der.length).put(payload).put((byte)der.length).put(der).array();
    }
    static File put(Path dir,String name,byte[] b)throws IOException{return Files.write(dir.resolve(name),b).toFile();}
    public static void main(String[] args)throws Exception{
        Path dir=new File(args[0]).toPath();
        KeyPair key=key("secp256r1"), foreign=key("secp256r1");
        CoopProfile.Verifier v=new CoopProfile.Verifier(key.getPublic().getEncoded());
        invalid(()->new CoopProfile.Verifier(key("secp384r1").getPublic().getEncoded()));
        invalid(()->new CoopProfile.Verifier(new byte[91]));
        Cart c=new Cart();
        byte[] p=c.payload(), record=sign(key,p), raw=sign(key,p);
        check(!Arrays.equals(record,raw),"independent signatures");
        byte[] stock=digest(c.base),out=digest(c.out);
        File src=put(dir,"input",c.base),file=put(dir,"signed",c.bps(record,false));
        File next=put(dir,"signed2",c.bps(raw,false));File dst=dir.resolve("output").toFile();
        BpsPatch.apply(src,file,dst);
        check(Arrays.equals(c.out,Files.readAllBytes(dst.toPath())),"enrolled BPS applies");
        check(Arrays.equals(record,v.admitBuilt(file,stock,c.base.length,out,c.out.length)),"exact build");
        check(Arrays.equals(raw,v.verify(next,stock,c.base.length,out,c.out.length)),"independent signature");
        CoopProfile.VerifiedCoopProfile a=v.parseVerified(record,out,c.out.length),b=v.parseVerified(raw,out,c.out.length);
        check(a.abi()==4&&a.romSize()==c.out.length&&Arrays.equals(a.romSha256(),out),"typed descriptor");
        check(Arrays.equals(a.profileDigest(),b.profileDigest()),"equal peer ID despite different signature");
        byte[] chatPayload=p.clone();chatPayload[5]=7;
        byte[] chatRecord=sign(key,chatPayload);
        File chatBps=put(dir,"signed-chat",c.bps(chatRecord,false));
        check(Arrays.equals(chatRecord,v.admitBuilt(chatBps,stock,c.base.length,out,c.out.length)),"ABI7 exact build");
        CoopProfile.VerifiedCoopProfile chat=v.parseVerified(chatRecord,out,c.out.length);
        check(chat.chatCapable()&&chat.abi()==7&&!a.chatCapable(),"chat only in ABI7");
        check(!Arrays.equals(a.profileDigest(),chat.profileDigest()),"wire identity changes with ABI");
        byte[] raised=record.clone();raised[5]=7;
        invalid(()->v.parseVerified(raised,out,c.out.length));
        byte[] stripped=chatRecord.clone();stripped[5]=4;
        invalid(()->v.parseVerified(stripped,out,c.out.length));
        byte[] chatReserved=chatPayload.clone();chatReserved[6]=1;
        invalid(()->v.parseVerified(sign(key,chatReserved),out,c.out.length));
        a.profileDigest()[0]^=9;a.romSha256()[0]^=7;
        check(Arrays.equals(a.romSha256(),out)&&Arrays.equals(a.profileDigest(),b.profileDigest()),"immutable digests");
        invalid(()->v.parseVerified(sign(foreign,p),out,c.out.length));
        invalid(()->v.parseVerified(record,out,c.out.length+1L));
        invalid(()->v.parseVerified(record,stock,c.out.length));
        invalid(()->v.parseVerified(record,null,c.out.length));
        invalid(()->v.parseVerified(Arrays.copyOf(record,record.length+1),out,c.out.length));
        byte[] changed=record.clone();changed[changed.length-1]^=1;
        invalid(()->v.parseVerified(changed,out,c.out.length));
        byte[] wrongDer=record.clone();wrongDer[113]=0x31;
        invalid(()->v.parseVerified(wrongDer,out,c.out.length));
        byte[] invalidAbi=p.clone();invalidAbi[5]=5;
        invalid(()->v.parseVerified(sign(key,invalidAbi),out,c.out.length));
        byte[] reserved=p.clone();reserved[7]=1;
        invalid(()->v.parseVerified(sign(key,reserved),out,c.out.length));
        invalid(()->v.admitBuilt(file,stock,c.base.length+1L,out,c.out.length));
        invalid(()->v.admitBuilt(file,out,c.base.length,out,c.out.length));
        invalid(()->v.admitBuilt(file,stock,c.base.length,stock,c.out.length));
        File alt=put(dir,"changed-instructions",c.bps(record,true));
        BpsPatch.apply(src,alt,dst);check(Arrays.equals(c.out,Files.readAllBytes(dst.toPath())),"different instructions yield same output");
        invalid(()->v.admitBuilt(alt,stock,c.base.length,out,c.out.length));
        byte[] badCrc=c.bps(record,false);badCrc[badCrc.length-1]^=1;
        invalid(()->v.admitBuilt(put(dir,"bad-crc",badCrc),stock,c.base.length,out,c.out.length));
        File ordinary=put(dir,"legacy",c.bps("ordinary BPS".getBytes(StandardCharsets.US_ASCII),false));
        BpsPatch.apply(src,ordinary,dst);
        check(v.admitBuilt(ordinary,stock,c.base.length,out,c.out.length)==null,"ordinary BPS has no co-op");
        for(int length:new int[]{4,120,186,65536}){
            byte[] malformed=new byte[length];System.arraycopy(p,0,malformed,0,4);
            File f=put(dir,"malformed-"+length,c.bps(malformed,false));
            invalid(()->v.admitBuilt(f,stock,c.base.length,out,c.out.length));
        }
        File wrongSigner=put(dir,"wrong-signer",c.bps(sign(foreign,p),false));
        invalid(()->v.admitBuilt(wrongSigner,stock,c.base.length,out,c.out.length));
        System.out.println("PASS "+n+" synthetic co-op admission controls");
    }
}
