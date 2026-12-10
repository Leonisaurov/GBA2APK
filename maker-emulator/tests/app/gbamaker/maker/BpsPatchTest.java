package app.gbamaker.maker;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.zip.CRC32;

public final class BpsPatchTest {
    static final int BIG=140000;
    static Path root;
    static byte[] base=new byte[288],target=new byte[BIG+5];
    static int checks;
    static void eq(boolean ok,String label){
        checks++;
        if(!ok)throw new AssertionError(label);
    }
    static long crc(byte[] in){
        CRC32 c=new CRC32(); c.update(in); return c.getValue();
    }
    static class Bps extends ByteArrayOutputStream {
        Bps(long src,long tgt,long meta) {
            bytes(new byte[]{'B','P','S','1'});
            vlv(src);vlv(tgt);vlv(meta);
        }
        void bytes(byte[] bytes){write(bytes,0,bytes.length);}
        void vlv(long x){
            while(x>=128) {
                write((int)(x%128));
                x=x/128-1;
            }
            write((int)(128+x));
        }
        void command(int kind,int len){vlv(4L*(len-1)+kind);}
        void le(long n){for(int i=0;i<4;i++)write((int)(n>>>(i*8)));}
        byte[] seal(long sourceCrc,long targetCrc){
            le(sourceCrc);le(targetCrc);le(crc(toByteArray()));return toByteArray();
        }
    }
    static byte[] mixed(){
        Bps p=new Bps(base.length,target.length,3);
        p.bytes(new byte[]{20,30,40});
        p.command(0,192); // preserve synthetic GBA header
        p.command(2,4);p.vlv(2*200);
        p.command(2,4);p.vlv(2*9+1); // move backward from 204 to 195
        p.command(1,3);p.bytes(new byte[]{7,8,9});
        p.command(3,BIG-203);p.vlv(2*200); // overlapping 3-byte pattern across multiple chunks
        p.command(3,5);p.vlv(2*(BIG-3)+1); // seek backwards to byte zero and copy header
        return p.seal(crc(base),crc(target));
    }
    static void expectSuccess(byte[] patch,byte[] output,String label)throws IOException {
        Path src=root.resolve("source.gba"), bps=root.resolve("good.bps"), out=root.resolve("game.gba");
        Files.write(src,base);Files.write(bps,patch);Files.write(out,new byte[]{120});
        BpsPatch.apply(src.toFile(),bps.toFile(),out.toFile());
        eq(Arrays.equals(output,Files.readAllBytes(out)),label);
        eq(Arrays.equals(base,Files.readAllBytes(src))&&Arrays.equals(patch,Files.readAllBytes(bps)),"inputs preserved "+label);
    }
    static void expectFailure(byte[] fixture,byte[] patch,String label)throws IOException{
        Path src=root.resolve("source.gba"),bps=root.resolve("bad.bps"),out=root.resolve("game.gba");
        Files.write(src,fixture);Files.write(bps,patch);Files.write(out,new byte[]{120});
        try{
            BpsPatch.apply(src.toFile(),bps.toFile(),out.toFile());
            throw new AssertionError("expected failure: "+label);
        }catch(IOException expected){eq(expected.getMessage()!=null,label);}
        eq(Arrays.equals(new byte[]{120},Files.readAllBytes(out)),"prior output preserved "+label);
        eq(Arrays.equals(fixture,Files.readAllBytes(src))&&Arrays.equals(patch,Files.readAllBytes(bps)),"reject did not edit inputs "+label);
        try(java.util.stream.Stream<Path> files=Files.list(root)){
            eq(!files.anyMatch(p->p.toString().endsWith(".part")),"no temporary residue "+label);
        }
    }
    public static void main(String[] args)throws Exception {
        root=Files.createTempDirectory("maker-bps-test-");
        try{
            for(int i=0;i<base.length;i++)base[i]=(byte)(19*i+3);
            base[0xb2]=(byte)0x96;
            System.arraycopy(base,0,target,0,192);
            System.arraycopy(base,200,target,192,4);
            System.arraycopy(base,195,target,196,4);
            for(int i=200;i<BIG;i++)target[i]=(byte)(7+(i-200)%3);
            System.arraycopy(base,0,target,BIG,5);
            byte[] golden=mixed();
            expectSuccess(golden,target,"four commands, negative relocations, metadata, overlap across chunks");
            byte[] shortTarget=Arrays.copyOf(base,192);
            Bps shrink=new Bps(base.length,192,0);shrink.command(0,192);
            expectSuccess(shrink.seal(crc(base),crc(shortTarget)),shortTarget,"shrink ROM with source command");
            byte[] wrongBase=base.clone();wrongBase[281]^=7;
            expectFailure(wrongBase,golden,"wrong ROM CRC at same size");
            expectFailure(target,golden,"already applied output");
            byte[] corrupt=golden.clone(); corrupt[corrupt.length-1]^=1;
            expectFailure(base,corrupt,"damaged patch CRC");
            Bps wrong=new Bps(base.length,192,0);wrong.command(0,192);
            expectFailure(base,wrong.seal(crc(base),crc(shortTarget)^1),"wrong result checksum with intact patch");
            Bps future=new Bps(base.length,192,0);future.command(3,192);future.vlv(0);
            expectFailure(base,future.seal(crc(base),crc(shortTarget)),"target copy before first emitted byte");
            Bps truncated=new Bps(base.length,192,0);truncated.command(1,192);truncated.bytes(new byte[191]);
            expectFailure(base,truncated.seal(crc(base),0),"truncated literal");
            Bps under=new Bps(base.length,192,0);under.command(0,191);
            expectFailure(base,under.seal(crc(base),0),"declared output not fully produced");
            Bps extra=new Bps(base.length,192,0);extra.command(0,192);extra.command(0,1);
            expectFailure(base,extra.seal(crc(base),crc(shortTarget)),"extra command after exact result");
            Bps metadata=new Bps(base.length,192,250);metadata.command(0,192);
            expectFailure(base,metadata.seal(crc(base),0),"truncated metadata");
            Bps over=new Bps(base.length,32L*1024*1024+1,0);
            expectFailure(base,over.seal(crc(base),0),"declared output exceeds GBA limit");
            Path src=root.resolve("source.gba"),patch=root.resolve("good.bps");
            try{BpsPatch.apply(src.toFile(),patch.toFile(),src.toFile());throw new AssertionError("same path accepted");}
            catch(IOException expected){eq(Arrays.equals(base,Files.readAllBytes(src)),"alias preserves source");}
            System.out.println("PASS BPS "+checks+" checks");
        }finally{
            try(java.util.stream.Stream<Path> files=Files.list(root)){
                for(Path p:(Iterable<Path>)files::iterator)Files.delete(p);
            }
            Files.delete(root);
        }
    }
}
