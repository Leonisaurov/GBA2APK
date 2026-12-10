package app.gbamaker.maker;

import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.io.InterruptedIOException;
import java.io.RandomAccessFile;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.Comparator;
import java.util.Random;
import java.util.zip.CRC32;

public final class UpsPatchTest {
    private static Path root, source, patch, result;
    private static final byte[] OLD = {12, 34, 56};
    private static int checks;

    private static void check(boolean ok, String message) {
        if (!ok) throw new AssertionError(message);
        ++checks;
    }

    private static void num(ByteArrayOutputStream out, int value) {
        // Encode independently from the reader: emit the least significant
        // digit and bias the remaining number down only for interior limbs.
        for (;;) {
            int low = value % 128;
            value /= 128;
            if (value == 0) { out.write(0x80 | low); return; }
            out.write(low);
            value -= 1;
        }
    }

    private static byte[] body(int base, int result, int... records) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write('U'); out.write('P'); out.write('S'); out.write('1');
        num(out, base); num(out, result);
        for (int b : records) out.write(b);
        return out.toByteArray();
    }

    private static long crc(byte[] bytes) {
        CRC32 c = new CRC32(); c.update(bytes); return c.getValue();
    }

    private static void le32(ByteArrayOutputStream out, long value) {
        for (int i=0;i<4;i++) {out.write((int)value & 255);value >>>=8;}
    }

    private static byte[] seal(byte[] body, long baseCrc, long resultCrc) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(body, 0, body.length);
        le32(out, baseCrc); le32(out, resultCrc);
        le32(out, crc(out.toByteArray()));
        return out.toByteArray();
    }

    private static int at(byte[] bytes, int pos) { return pos < bytes.length ? bytes[pos] & 255 : 0; }
    private static byte[] create(byte[] a, byte[] b) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] head = body(a.length,b.length);
        out.write(head,0,head.length);
        int lastEnd = 0;
        final int max = Math.max(a.length,b.length);
        for (int pos = 0; pos < max;) {
            if (at(a,pos) == at(b,pos)) {++pos; continue;}
            num(out,pos - lastEnd);
            do {out.write(at(a,pos)^at(b,pos)); ++pos;}
            while (pos < max && at(a,pos) != at(b,pos));
            out.write(0);
            lastEnd = ++pos;
        }
        return seal(out.toByteArray(),crc(a),crc(b));
    }

    private static void pack(byte[] a, byte[] bytes) throws IOException {
        Files.write(source,a); Files.write(patch,bytes); Files.write(result,OLD);
    }

    private static void success(byte[] a, byte[] b) throws IOException {
        byte[] bytes=create(a,b);
        pack(a,bytes);
        UpsPatch.apply(source.toFile(), patch.toFile(), result.toFile());
        check(Arrays.equals(Files.readAllBytes(result),b),"output bytes");
        check(Arrays.equals(Files.readAllBytes(source),a),"source unchanged");
        check(Arrays.equals(Files.readAllBytes(patch),bytes),"patch unchanged");
        noStaging();
    }

    private static void noStaging() throws IOException {
        try (java.util.stream.Stream<Path> paths=Files.list(root)) {
            check(paths.noneMatch(x->x.getFileName().toString().startsWith(".ups-")),"staging file removed");
        }
    }

    private static void denied(byte[] base, byte[] bytes, String message) throws IOException {
        pack(base,bytes);
        try {
            UpsPatch.apply(source.toFile(),patch.toFile(),result.toFile());
            throw new AssertionError("Accepted malformed patch");
        } catch (IOException err) {
            check(err.getMessage().contains(message), "Expected "+message+", got "+err);
        }
        check(Arrays.equals(Files.readAllBytes(result),OLD),"existing destination intact");
        check(Arrays.equals(Files.readAllBytes(source),base),"original intact on failure");
        check(Arrays.equals(Files.readAllBytes(patch),bytes),"patch intact on failure");
        noStaging();
    }

    private static byte[] fixture(int n) {
        byte[] out = new byte[n];
        if (n >= 192) {
            out[3]=(byte)0xea;
            out[0xb2]=(byte)0x96;
        }
        return out;
    }

    private static void tests() throws IOException {
        Random rnd=new Random(7813829L);
        byte[] a=fixture(192), b=a.clone();
        b[0]=(byte) 85;
        b[129]=(byte) 129;
        b[191]=(byte)255;
        success(a,b);
        success(b,b); // identity patch is not interpreted as backwards
        byte[] larger=Arrays.copyOf(b,35_001);
        for(int i=200;i<=16_638;i++)larger[i]=42; // hunk spans full internal chunk
        larger[34999]=1; larger[35000]=(byte)255; // nonzero XOR at final real byte
        success(a,larger);
        success(larger,b);
        success(Arrays.copyOf(a,300),a); // valid zero conceptual tail with no hunks
        success(a,Arrays.copyOf(a,65_537)); // pure zero padding
        for(int i=0;i<56;i++){
            byte[] x=new byte[192+rnd.nextInt(1700)], y;
            rnd.nextBytes(x);
            y=Arrays.copyOf(x,192+rnd.nextInt(1700));
            for(int j=0;j<77;j++)y[rnd.nextInt(y.length)]=(byte) rnd.nextInt();
            success(x,y);
        }
        byte[] valid=create(a,b);
        denied(b,valid,"ya coincide");
        denied(larger,create(a,larger),"ya coincide");
        byte[] damaged=valid.clone(); damaged[damaged.length-1]^=1;
        denied(a,damaged,"no coincide su CRC32");
        byte[] wrong=a.clone(); wrong[33]=5;
        denied(wrong,valid,"otra revisión");
        denied(a,seal(body(192,192),crc(a),crc(b)),"resultado UPS no coincide");
        denied(a,seal(body(192,192,0x80,85),crc(a),crc(b)),"truncado antes del pie");
        denied(a,seal(body(192,192,0x00),crc(a),crc(b)),"truncado antes del pie");
        denied(a,seal(body(192,192,0x81,0x00),crc(a),crc(a)),"XOR UPS vacío");
        denied(a,seal(body(192,192,0x3f,0x80,1,2,0),crc(a),crc(a)),"XOR UPS fuera");
        denied(a,seal(body(192,192,0x40,0x80,1,0x00),crc(a),crc(a)),"XOR UPS fuera");
        denied(a,seal(body(192,192,0x7f,0x7f,0x7f,0x7f,0x80),crc(a),crc(a)),"Desplazamiento UPS fuera");
        denied(a,seal(body(192,192,0x3f,0x80,3,0,0x80,5,0),crc(a),crc(a)),"Desplazamiento UPS fuera");
        byte[] longer=Arrays.copyOf(a,200); longer[199]=7;
        denied(longer,seal(body(200,192),crc(longer),crc(a)),"cola conceptual");
        denied(longer,seal(body(200,192,0x47,0x80,8,0),crc(longer),crc(a)),"cola conceptual");
        denied(a,seal(body(192,32*1024*1024+1),crc(a),0),"Resultado UPS supera");
        denied(a,seal(body(192,191),crc(a),0),"al menos 192");
        denied(a,seal(new byte[]{'U','P','S','2',(byte)0x80,(byte)0x80},crc(a),0),"Firma UPS1");
        denied(a,new byte[] {'U','P','S','1'},"truncado");
        pack(a,valid);
        try {
            UpsPatch.apply(source.toFile(),patch.toFile(),source.toFile());
            throw new AssertionError("Accepted same-file destination");
        } catch(IOException err) {check(err.getMessage().contains("archivo distinto"),err.toString());}
        Path alias=root.resolve("alias"); Files.createLink(alias,source);
        try {
            UpsPatch.apply(source.toFile(),patch.toFile(),alias.toFile());
            throw new AssertionError("Accepted hard-link destination");
        } catch(IOException err) {check(err.getMessage().contains("archivo distinto"),err.toString());}
        check(Arrays.equals(Files.readAllBytes(source),a),"hard link rejection preserves input");
        Files.delete(alias);
        try {
            Thread.currentThread().interrupt();
            UpsPatch.apply(source.toFile(),patch.toFile(),result.toFile());
            throw new AssertionError("Accepted cancelled patch");
        } catch(InterruptedIOException ok) {
            check(Arrays.equals(Files.readAllBytes(result),OLD),"cancelled patch atomic");
        } finally { Thread.interrupted(); }

        int cap=32*1024*1024;
        CRC32 zeros=new CRC32();
        byte[] small=new byte[64*1024];
        for (int i=0;i<cap;i+=small.length) zeros.update(small);
        try (RandomAccessFile f=new RandomAccessFile(source.toFile(),"rw")) {
            f.setLength(0); f.setLength(cap);
        }
        Files.write(patch,seal(body(cap,cap),zeros.getValue(),zeros.getValue()));
        UpsPatch.apply(source.toFile(),patch.toFile(),result.toFile());
        check(Files.size(result)==cap,"exact max size");
        CRC32 got=new CRC32();
        try (InputStream in=Files.newInputStream(result)) {
            for(int n;(n=in.read(small))!=-1;) got.update(small,0,n);
        }
        check(got.getValue()==zeros.getValue(),"max result CRC");
        try (RandomAccessFile f=new RandomAccessFile(source.toFile(),"rw")) { f.setLength(cap+1L); }
        try {
            UpsPatch.apply(source.toFile(),patch.toFile(),result.toFile());
            throw new AssertionError("accepted oversized source");
        } catch (IOException e) {check(e.getMessage().contains("32 MiB"),"wrong oversize source error");}
        try (RandomAccessFile f=new RandomAccessFile(source.toFile(),"rw")) { f.setLength(cap); }
        try (RandomAccessFile f=new RandomAccessFile(patch.toFile(),"rw")) {f.setLength(128L*1024*1024+1);}
        try {
            UpsPatch.apply(source.toFile(),patch.toFile(),result.toFile());
            throw new AssertionError("accepted oversized patch");
        } catch (IOException e) {check(e.getMessage().contains("128 MiB"),"wrong oversize patch error");}
        noStaging();
    }

    public static void main(String[] args) throws Exception {
        root=Files.createTempDirectory("maker-ups-test");
        source=root.resolve("source.gba"); patch=root.resolve("change.ups"); result=root.resolve("output.gba");
        try {
            tests();
            System.out.println("PASS UPS forward/size/CRC/bounds/preservation checks: "+checks);
        } finally {
            try (java.util.stream.Stream<Path> paths=Files.walk(root)) {
                for (Path p : (Iterable<Path>)paths.sorted(Comparator.reverseOrder())::iterator)
                    Files.deleteIfExists(p);
            }
        }
    }
}
