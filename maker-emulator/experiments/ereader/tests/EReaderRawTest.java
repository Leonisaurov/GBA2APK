package com.gitsnup.mgbaandroid;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Arrays;

public final class EReaderRawTest {
    private static void ok(boolean yes){ if (!yes) throw new AssertionError(); }
    private static void refused(byte[] b) throws IOException {
        try {EReaderRaw.read(new ByteArrayInputStream(b));throw new AssertionError("accepted "+b.length);}
        catch (IOException expected) {ok(expected.getMessage()!=null);}
    }
    public static void main(String[] args) throws IOException {
        for (int size : new int[]{1872,2912}) {
            byte[] input=new byte[size];
            for (int i=0;i<input.length;i++) input[i]=(byte)(i*17);
            ok(Arrays.equals(input,EReaderRaw.read(new ByteArrayInputStream(input))));
            InputStream bytewise=new ByteArrayInputStream(input) {
                int calls;
                @Override public synchronized int read(byte[] b,int off,int len) {
                    if (++calls%3==0) return 0;
                    return super.read(b,off,Math.min(7,len));
                }
            };
            ok(Arrays.equals(input,EReaderRaw.read(bytewise)));
            byte[] uniform=new byte[size];
            refused(uniform);
            Arrays.fill(uniform,(byte)0xff);
            refused(uniform);
        }
        for (int size : new int[]{0,1,1308,1344,1871,1873,2076,2112,2911,2913,3520,5456}) {
            byte[] input=new byte[size];
            if (size>1) input[1]=1;
            refused(input);
        }
        final int[] count={0};
        try {
            EReaderRaw.read(new InputStream() {
                @Override public int read(){return count[0]++%256;}
            });
            throw new AssertionError("infinite stream accepted");
        } catch (IOException expected){ ok(count[0]==2913); }
        System.out.println("PASS both raw sizes intact and 17 refusal/boundary cases");
    }
}
