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

    private static void coopCustody() throws Exception {
        byte[] fixtureRecord=new byte[183]; // Packaging only. Signature admission is independently tested.
        fixtureRecord[0]='G';fixtureRecord[1]='C';fixtureRecord[2]='P';fixtureRecord[3]='R';
        byte[] template=sample(null,true,true),cart=rom();
        ByteArrayOutputStream approved=new ByteArrayOutputStream();
        TemplateApk.materialize(new ByteArrayInputStream(template),new ByteArrayInputStream(cart),
            approved,null,null,null,fixtureRecord);
        Map<String,byte[]> positive=contents(approved.toByteArray()),ordinary=contents(generate(template,null));
        check(Arrays.equals(positive.remove(TemplateApk.COOP_PROFILE_ENTRY),fixtureRecord),"exact admitted record");
        check(positive.keySet().equals(ordinary.keySet()),"record is the only additional asset");
        for(String name:ordinary.keySet())check(Arrays.equals(ordinary.get(name),positive.get(name)),
            "no changed data outside profile: "+name);
        for(String name:Arrays.asList(TemplateApk.COOP_PROFILE_ENTRY,"ASSETS/COOP-PROFILE.V1",
                TemplateApk.COOP_PROFILE_ENTRY+"/payload")){
            fails(sample(name,true,true),new ByteArrayInputStream(cart),"already contains a co-op profile");
        }
        for(byte[] bad:new byte[][]{new byte[183],Arrays.copyOf(fixtureRecord,186),Arrays.copyOf(fixtureRecord,120)}){
            ByteArrayOutputStream out=new ByteArrayOutputStream();
            try{
                TemplateApk.materialize(new ByteArrayInputStream(template),new ByteArrayInputStream(cart),out,null,null,null,bad);
                throw new AssertionError("bad profile shape accepted");
            }catch(IOException refusal){
                check(refusal.getMessage().contains("profile envelope")&&out.size()==0,"profile refusal before write");
            }
        }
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

    private static byte[] png(int size,int pixel) throws IOException {
        java.awt.image.BufferedImage image = new java.awt.image.BufferedImage(size, size,
                java.awt.image.BufferedImage.TYPE_INT_ARGB);
        for (int y=0;y<size;y++) for (int x=0;x<size;x++) image.setRGB(x,y,pixel^(x<<8)^y);
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        if (!javax.imageio.ImageIO.write(image, "png", bytes)) throw new IOException("No PNG encoder");
        return bytes.toByteArray();
    }

    private static byte[] withIcon(String path, byte[] icon) throws IOException {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (ZipOutputStream out = new ZipOutputStream(bytes)) {
            entry(out, "AndroidManifest.xml", MANIFEST, false);
            entry(out, "classes.dex", new byte[112], false);
            entry(out, "resources.arsc", ARSC, true);
            entry(out, "res/drawable/untouched.png", new byte[]{5,0}, true);
            entry(out, path, icon, false);
        }
        return bytes.toByteArray();
    }

    private static byte[] generate(byte[] template, byte[] icon) throws IOException {
        ByteArrayOutputStream dest = new ByteArrayOutputStream();
        TemplateApk.materialize(new ByteArrayInputStream(template), new ByteArrayInputStream(rom()), dest, null, icon);
        return dest.toByteArray();
    }

    private static Map<String, byte[]> contents(byte[] apk) throws IOException {
        Map<String, byte[]> all = new HashMap<>();
        try (ZipInputStream zip = new ZipInputStream(new ByteArrayInputStream(apk))) {
            ZipEntry e;
            byte[] buf = new byte[8192];
            while ((e=zip.getNextEntry())!=null) {
                ByteArrayOutputStream payload = new ByteArrayOutputStream();
                int n;
                while ((n=zip.read(buf))!=-1) payload.write(buf,0,n);
                all.put(e.getName(),payload.toByteArray());
            }
        }
        return all;
    }

    private static void iconFails(byte[] template, byte[] icon, String error) throws Exception {
        try {
            generate(template, icon);
            throw new AssertionError("expected rejection: "+error);
        } catch (IOException e) {
            check(e.getMessage().contains(error), e.toString());
        }
    }

    private static void iconTests(String[] args) throws Exception {
        byte[] normal = png(TemplateApk.ICON_SIZE,0xff334455);
        byte[] fresh = png(TemplateApk.ICON_SIZE,0xffbb9900);
        byte[] template = withIcon(TemplateApk.ICON_ENTRY,normal);
        byte[] result = generate(template,fresh);
        Map<String,byte[]> old = contents(generate(template,null)), changed = contents(result);
        check(old.keySet().equals(changed.keySet()),"no extra paths");
        check(Arrays.equals(old.get(TemplateApk.ICON_ENTRY),normal),"legacy placeholder retained");
        check(Arrays.equals(changed.get(TemplateApk.ICON_ENTRY),fresh),"raw normalized PNG replaced exactly");
        String credits="Portada de prueba — crédito y URL\n";
        ByteArrayOutputStream attributed=new ByteArrayOutputStream();
        TemplateApk.materialize(new ByteArrayInputStream(template),new ByteArrayInputStream(rom()),attributed,null,fresh,credits);
        Map<String,byte[]> credited=contents(attributed.toByteArray());
        check(Arrays.equals(credited.get(TemplateApk.COVER_CREDITS_ENTRY),credits.getBytes(java.nio.charset.StandardCharsets.UTF_8)),
                "UTF-8 attribution preserved exactly");
        check(!changed.containsKey(TemplateApk.COVER_CREDITS_ENTRY),"unattributed build does not add credits");
        try{
            TemplateApk.materialize(new ByteArrayInputStream(template),new ByteArrayInputStream(rom()),
                new ByteArrayOutputStream(),null,null,credits);
            throw new AssertionError("credits without icon accepted");
        }catch(IOException expected){check(expected.getMessage().contains("attribution"),"credits without icon refused");}
        iconFails(sample(TemplateApk.COVER_CREDITS_ENTRY,true,true),fresh,"already contains cover credits");
        for (String name: old.keySet()) if (!name.equals(TemplateApk.ICON_ENTRY))
            check(Arrays.equals(old.get(name),changed.get(name)),"unrelated entry retained: "+name);
        for (String name: Arrays.asList("AndroidManifest.xml","resources.arsc","res/drawable/untouched.png",
                TemplateApk.ICON_ENTRY))
            check(localDataOffset(result,name)%4==0,"icon rewrite preserves ZIP alignment: "+name);
        byte[] crc = fresh.clone();
        crc[crc.length-1] ^= 1;
        iconFails(template,crc,"Invalid 192x192 launcher PNG");
        iconFails(template,Arrays.copyOf(fresh,fresh.length+1),"Invalid 192x192 launcher PNG");
        iconFails(template,png(TemplateApk.ICON_SIZE-1,0xff008800),"Invalid 192x192 launcher PNG");
        iconFails(template,new byte[TemplateApk.MAX_ICON_BYTES+1],"exceeds size limit");
        iconFails(withIcon(TemplateApk.ICON_ENTRY,new byte[]{5,9}),fresh,"Invalid 192x192 launcher PNG");
        iconFails(sample(null,true,true),fresh,"Missing compiled Player launcher icon");
        iconFails(withIcon("res/drawable-nodpi/maker_game_icon.png",normal),fresh,
                "Missing compiled Player launcher icon");

        if (args.length != 0) {
            if (args.length != 2) throw new IllegalArgumentException("TemplateApkTest [APKC_TEMPLATE RESULT]");
            byte[] actual = java.nio.file.Files.readAllBytes(java.nio.file.Paths.get(args[0]));
            byte[] custom = generate(actual,fresh);
            check(Arrays.equals(contents(custom).get(TemplateApk.ICON_ENTRY),fresh),"APKC compiled launcher rewritten");
            check(Arrays.equals(contents(actual).get("resources.arsc"),contents(custom).get("resources.arsc")),
                    "APKC resource table remains byte-exact");
            java.nio.file.Files.write(java.nio.file.Paths.get(args[1]),custom);
        }
    }

    public static void main(String[] args) throws Exception {
        positives();
        coopCustody();
        iconTests(args);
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
        System.out.println("PASS APK streaming, manifest patch, resource/local ZIP alignment, signatures, native libs, launcher artwork, and GBA bounds");
    }
}
