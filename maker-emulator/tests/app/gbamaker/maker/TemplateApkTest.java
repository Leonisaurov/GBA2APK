package app.gbamaker.maker;

import java.io.*;
import java.util.*;
import java.util.zip.*;

public final class TemplateApkTest {
    private static final byte[] MANIFEST={3,0,8,0,9,0,0,0,42};
    private static final byte[] LIB={1,9,3,4,6};
    private static final byte[] ARSC={6,5,4,3};

    private static class GuardInput extends ByteArrayInputStream {
        boolean closed=false;
        GuardInput(byte[] bytes) { super(bytes); }
        @Override public void close(){closed=true;}
    }

    private static class GuardOutput extends ByteArrayOutputStream {
        boolean closed=false;
        @Override public void close(){closed=true;}
    }

    private static void entry(ZipOutputStream out,String name,byte[] data,boolean stored) throws IOException {
        ZipEntry e=new ZipEntry(name);
        if(stored) {
            CRC32 crc=new CRC32();
            crc.update(data);
            e.setMethod(ZipEntry.STORED);
            e.setSize(data.length);
            e.setCompressedSize(data.length);
            e.setCrc(crc.getValue());
        }
        out.putNextEntry(e);
        out.write(data);
        out.closeEntry();
    }

    private static byte[] sample(String extra, boolean includeDex, boolean storedArsc) throws IOException {
        ByteArrayOutputStream bytes=new ByteArrayOutputStream();
        try(ZipOutputStream out=new ZipOutputStream(bytes)) {
            entry(out,"AndroidManifest.xml",MANIFEST,false);
            if(includeDex) entry(out,"classes.dex",new byte[112],false);
            entry(out,"res/メニュー.png",new byte[]{7,9},true);
            entry(out,"lib/arm64-v8a/libmgba.so",LIB,true);
            entry(out,"resources.arsc",ARSC,storedArsc);
            entry(out,"META-INF/MANIFEST.MF",new byte[]{1},false);
            entry(out,"META-INF/old.SF",new byte[]{2},false);
            entry(out,"META-INF/old.RSA",new byte[]{3},false);
            entry(out,"META-INF/LICENSE",new byte[]{4},false);
            if(extra!=null) entry(out,extra,new byte[]{4},false);
        }
        return bytes.toByteArray();
    }

    private static byte[] rom() {
        byte[] rom=new byte[220];
        new Random(82).nextBytes(rom);
        rom[0xb2]=(byte)0x96;
        return rom;
    }

    private static int le(byte[] b,int p,int width){
        int n=0;
        for(int i=0;i<width;i++) n|=(b[p+i]&255)<<(8*i);
        return n;
    }

    private static int localDataOffset(byte[] apk,String name){
        byte[] raw=name.getBytes(java.nio.charset.StandardCharsets.UTF_8);
        for(int i=0;i<=apk.length-30-raw.length;i++){
            if(le(apk,i,4)==0x04034b50&&le(apk,i+26,2)==raw.length&&
                    Arrays.equals(Arrays.copyOfRange(apk,i+30,i+30+raw.length),raw))
                {
                    int extra=i+30+raw.length, bytes=le(apk,i+28,2);
                    if (bytes!=0)
                        check(bytes>=6 && le(apk,extra,2)==0xd935
                                &&le(apk,extra+2,2)==bytes-4 && le(apk,extra+4,2)==4,
                                "well-formed apksig alignment extra");
                    return extra+bytes;
                }
        }
        throw new AssertionError("missing local header: "+name);
    }

    private static void positives() throws Exception {
        final GuardOutput dest=new GuardOutput();
        final byte[] rom=rom();
        final GuardInput player=new GuardInput(sample(null,true,true)), cart=new GuardInput(rom);
        long size=TemplateApk.materialize(player,cart,dest,input->{
            if(!Arrays.equals(MANIFEST,input)) throw new IOException("Unexpected manifest input");
            input[8]=99;
            return input;
        });
        check(size==rom.length && !player.closed && !cart.closed && !dest.closed, "stream ownership");
        final byte[] out=dest.toByteArray();
        Map<String,byte[]> files=new HashMap<>();
        Map<String,Integer> method=new HashMap<>();
        try(ZipInputStream unzip=new ZipInputStream(new ByteArrayInputStream(out))){
            ZipEntry next;
            byte[] chunk=new byte[128];
            while((next=unzip.getNextEntry())!=null) {
                ByteArrayOutputStream bytes=new ByteArrayOutputStream();
                int got;
                while((got=unzip.read(chunk))!=-1) bytes.write(chunk,0,got);
                files.put(next.getName(),bytes.toByteArray());
                method.put(next.getName(),next.getMethod());
            }
        }
        check(files.size()==7, "only signatures stripped");
        check(files.get("AndroidManifest.xml")[8]==99, "manifest patch");
        check(files.get("META-INF/LICENSE")[0]==4,"license retained");
        check(Arrays.equals(ARSC,files.get("resources.arsc")),"resources");
        check(Arrays.equals(LIB,files.get("lib/arm64-v8a/libmgba.so")),"native bytes");
        check(method.get("resources.arsc")==ZipEntry.STORED,"resource method");
        check(method.get("lib/arm64-v8a/libmgba.so")==ZipEntry.DEFLATED,"lib method");
        check(Arrays.equals(rom,files.get(TemplateApk.ROM_ENTRY)),"embedded exact payload");
        for (String entry : Arrays.asList("AndroidManifest.xml","resources.arsc","res/メニュー.png"))
            check(localDataOffset(out,entry)%4==0, "4-byte local alignment");
    }

    private static void check(boolean ok, String why){if(!ok)throw new AssertionError(why);}

    private static void fails(byte[] template,InputStream rom,String message) throws Exception {
        try {
            TemplateApk.materialize(new ByteArrayInputStream(template),rom,new ByteArrayOutputStream());
            throw new AssertionError("expected rejection: "+message);
        } catch(IOException e) {
            check(e.getMessage().contains(message), e.toString());
        }
    }

    private static void repeat(byte[] input,String from,String to) {
        final byte[] bytes=from.getBytes(java.nio.charset.StandardCharsets.US_ASCII);
        final byte[] newBytes=to.getBytes(java.nio.charset.StandardCharsets.US_ASCII);
        if(bytes.length!=newBytes.length)throw new AssertionError("bad rename");
        for(int i=0;i+bytes.length<=input.length;i++)
            if(Arrays.equals(bytes,Arrays.copyOfRange(input,i,i+bytes.length)))
                System.arraycopy(newBytes,0,input,i,bytes.length);
    }

    public static void main(String[] args) throws Exception {
        positives();
        byte[] template=sample(null,true,true);
        byte[] rom=rom();
        fails(template,new ByteArrayInputStream(new byte[12]),"Truncated GBA header");
        fails(template,new ByteArrayInputStream(new byte[200]),"Invalid GBA header");
        fails(sample("assets/game.gba",true,true),new ByteArrayInputStream(rom),"already contains");
        fails(sample("assets/Game.gba/sub",true,true),new ByteArrayInputStream(rom),"already contains");
        fails(sample("a/../b",true,true),new ByteArrayInputStream(rom),"Invalid or duplicate");
        fails(sample(null,false,true),new ByteArrayInputStream(rom),"Missing required");
        fails(sample(null,true,false),new ByteArrayInputStream(rom),"must be STORED");
        byte[] dupe=sample("classes.aaa",true,true);
        repeat(dupe,"classes.aaa","classes.dex");
        fails(dupe,new ByteArrayInputStream(rom),"Invalid or duplicate");
        class Burst extends InputStream {
            int left=TemplateApk.MAX_ROM_BYTES+1;
            public int read(){if(left<=0)return -1;return left--==TemplateApk.MAX_ROM_BYTES+1-0xb2?0x96:0;}
            public int read(byte[] b,int off,int n) {
                if(left<=0)return -1;
                int size=Math.min(n,left);
                Arrays.fill(b,off,off+size,(byte)0);
                left-=size;
                return size;
            }
        }
        fails(template,new Burst(),"exceeds size limit");
        Burst exact=new Burst();
        exact.left--;
        InputStream atLimit=new FilterInputStream(exact) {
            int header=0;
            @Override public int read() throws IOException {
                int b=super.read();
                return header++==0xb2?0x96:b;
            }
        };
        check(TemplateApk.materialize(new ByteArrayInputStream(template),atLimit,new ByteArrayOutputStream())
               ==TemplateApk.MAX_ROM_BYTES,"exact 32 MiB bound");
        System.out.println("PASS APK streaming, manifest patch, resource/local ZIP alignment, signatures, native libs, and GBA bounds");
    }
}
