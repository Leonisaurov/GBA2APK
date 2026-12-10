package app.gbamaker.maker;

import java.awt.image.BufferedImage;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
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
