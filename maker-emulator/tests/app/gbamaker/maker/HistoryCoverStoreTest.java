package app.gbamaker.maker;

import java.awt.image.BufferedImage;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.zip.*;
import javax.imageio.ImageIO;

public final class HistoryCoverStoreTest {
    private interface Attempt { void run() throws IOException; }
    private static void fail(Attempt attempt) throws IOException {
        try{attempt.run();}catch(IOException ok){return;}
        throw new AssertionError("Invalid private file operation accepted");
    }
    private static void check(boolean ok,String what){
        if(!ok)throw new AssertionError(what);
    }
    private static Map<String,byte[]> generated(HistoryCoverStore.Cover cover) throws IOException {
        ByteArrayOutputStream template=new ByteArrayOutputStream();
        try(ZipOutputStream zip=new ZipOutputStream(template)){
            String[] files={"AndroidManifest.xml","classes.dex","resources.arsc",TemplateApk.ICON_ENTRY};
            byte[][] values={{3,0,8,0,9,0,0,0,42},new byte[112],{6,5,4,3},cover.png};
            for(int i=0;i<files.length;i++){
                ZipEntry entry=new ZipEntry(files[i]);
                if(files[i].equals("resources.arsc")){
                    CRC32 crc=new CRC32();
                    crc.update(values[i]);
                    entry.setMethod(ZipEntry.STORED);
                    entry.setSize(values[i].length);
                    entry.setCompressedSize(values[i].length);
                    entry.setCrc(crc.getValue());
                }
                zip.putNextEntry(entry);
                zip.write(values[i]);
                zip.closeEntry();
            }
        }
        byte[] rom=new byte[220];
        rom[0xb2]=(byte)0x96;
        ByteArrayOutputStream out=new ByteArrayOutputStream();
        TemplateApk.materialize(new ByteArrayInputStream(template.toByteArray()),new ByteArrayInputStream(rom),
            out,null,cover.png,HistoryCoverStore.apkCredits(cover.credits));
        Map<String,byte[]> files=new HashMap<>();
        try(ZipInputStream zip=new ZipInputStream(new ByteArrayInputStream(out.toByteArray()))){
            for(ZipEntry entry;(entry=zip.getNextEntry())!=null;){
                ByteArrayOutputStream value=new ByteArrayOutputStream();
                byte[] block=new byte[256];
                for(int n;(n=zip.read(block))!=-1;)value.write(block,0,n);
                files.put(entry.getName(),value.toByteArray());
            }
        }
        return files;
    }

    public static void main(String[] args) throws Exception {
        Path test=Files.createTempDirectory("maker-cover-test-");
        try{
            Path root=test.resolve("private"), outside=test.resolve("outside");
            Files.createDirectory(outside);
            Path marker=outside.resolve("marker");
            byte[] sentinel="outside".getBytes(StandardCharsets.UTF_8);
            Files.write(marker,sentinel);
            HistoryCoverStore store=new HistoryCoverStore(root);
            BufferedImage bitmap=new BufferedImage(192,192,BufferedImage.TYPE_INT_ARGB);
            bitmap.setRGB(1,3,0xffba0903);
            ByteArrayOutputStream bytes=new ByteArrayOutputStream();
            ImageIO.write(bitmap,"png",bytes);
            byte[] png=bytes.toByteArray();
            String attribution="Autora ñ — CC BY 4.0";
            String retained=store.put(png,attribution), removed=store.put(png,"Old cover");
            HistoryCoverStore.Cover restored=new HistoryCoverStore(root).get(retained);
            check(Arrays.equals(restored.png,png)&&attribution.equals(restored.credits),"exact offline round trip");
            // Model an edit replacing the same history profile with local
            // artwork. Persist exactly the PNG the generated APK consumes.
            bitmap.setRGB(1,3,0xff16a2b9);
            bytes.reset();
            ImageIO.write(bitmap,"png",bytes);
            byte[] picked=bytes.toByteArray();
            check(!Arrays.equals(picked,png),"test cover really changes");
            HistoryCoverStore.Cover local=HistoryCoverStore.Cover.local(picked);
            check(HistoryCoverStore.apkCredits(local.credits)==null,"private marker is not APK attribution");
            check(attribution.equals(HistoryCoverStore.apkCredits(attribution)),"catalog credit unchanged");
            String replacement=store.put(local.png,local.credits);
            check(Arrays.equals(store.get(retained).png,png),"old thumbnail remains before the history commit");
            HistoryCoverStore.Cover replaced=new HistoryCoverStore(root).get(replacement);
            check(Arrays.equals(replaced.png,picked)&&HistoryCoverStore.isLocal(replaced.credits),
                "fresh store restores chosen local PNG without source/grant");
            Map<String,byte[]> before=generated(local),after=generated(replaced);
            check(Arrays.equals(before.get(TemplateApk.ICON_ENTRY),picked) &&
                Arrays.equals(after.get(TemplateApk.ICON_ENTRY),picked),"edited and regenerated APK match chosen PNG");
            check(!before.containsKey(TemplateApk.COVER_CREDITS_ENTRY) && !after.containsKey(TemplateApk.COVER_CREDITS_ENTRY),
                "private provenance not exported before or after restart");
            check(attribution.equals(new String(generated(restored).get(TemplateApk.COVER_CREDITS_ENTRY),
                StandardCharsets.UTF_8)),"catalog attribution still exported unchanged");
            store.prune(new LinkedHashSet<>(Arrays.asList(retained,replacement)));
            check(Arrays.equals(store.get(replacement).png,picked),"replacement survives history cleanup");
            Files.write(root.resolve("unowned.txt"),sentinel);
            Path alias=root.resolve("00000000-0000-0000-0000-000000000000.art");
            Files.createSymbolicLink(alias,marker);
            fail(()->store.get("00000000-0000-0000-0000-000000000000"));
            fail(()->store.get("../outside/marker"));
            fail(()->store.remove(marker.toAbsolutePath().toString()));
            fail(()->store.put(new byte[99],attribution));
            fail(()->store.put(png,null));
            char[] oversized=new char[16*1024+1]; Arrays.fill(oversized,'a');
            fail(()->store.put(png,new String(oversized)));
            Path linkedRoot=test.resolve("root-link");
            Files.createSymbolicLink(linkedRoot,outside);
            fail(()->new HistoryCoverStore(linkedRoot).put(png,attribution));
            fail(()->new HistoryCoverStore(linkedRoot).prune(Collections.emptySet()));
            store.prune(Collections.singleton(retained));
            fail(()->store.get(removed));
            check(!Files.exists(alias,LinkOption.NOFOLLOW_LINKS),"orphan symlink removed without following");
            check(Files.exists(root.resolve("unowned.txt"))&&Arrays.equals(Files.readAllBytes(marker),sentinel),"foreign files untouched");
            check(Arrays.equals(store.get(retained).png,png),"retained cover not deleted");
            Files.write(root.resolve(retained+".art"),new byte[]{71,66,67,49,127,-1,-1,-1,0,0,0,1});
            fail(()->store.get(retained));
            store.prune(Collections.emptySet());
            check(!Files.exists(root.resolve(retained+".art")),"forget removes final cover file");
            System.out.println("PASS private cover storage: offline round trip, cleanup, bounds and path confinement");
        }finally{
            try(java.util.stream.Stream<Path> paths=Files.walk(test)){
                for(Path path:(Iterable<Path>)paths.sorted(Comparator.reverseOrder())::iterator)Files.delete(path);
            }
        }
    }
}
