package com.gitsnup.mgbaandroid;

import java.util.Arrays;

public final class SpeedPcmTest {
    private static void eq(int actual,int expected){
        if(actual!=expected)throw new AssertionError(actual+" != "+expected);
    }
    public static void main(String[] args){
        final int size=27280;
        short[] source=new short[size*2];
        for(int i=0;i<size;i++){
            source[i*2]=(short)(Math.sin(i*.06)*32123);
            source[i*2+1]=(short)(Math.cos(i*.099)*29001);
        }
        int comparisons=0;
        for(int speed:new int[]{1,2,4,6,8,10}){
            SpeedPcm resampler=new SpeedPcm();resampler.reset(speed);
            int expectedCount=size*2/speed;
            short[] out=new short[expectedCount*2];
            short[] packet=new short[640*4];
            int frames=0,written=0;
            while(frames<size){
                int n=Math.min(size-frames,1+(frames*13+3)%640);
                short[] in=Arrays.copyOfRange(source,frames*2,(frames+n)*2);
                int produced=resampler.convert(in,n,packet);
                System.arraycopy(packet,0,out,written*2,produced*2);
                written+=produced;frames+=n;
            }
            eq(written,expectedCount);
            int group=Math.max(1,speed/2);
            int nonzero=0;
            for(int i=0;i<written;i++){
                for(int c=0;c<2;c++){
                    int index=(speed==1?i/2:i*group);
                    int expected=0;
                    for(int j=0;j<group;j++)expected+=source[(index+j)*2+c];
                    eq(out[i*2+c],expected/group);
                    if(out[i*2+c]!=0)nonzero++;
                    comparisons++;
                }
            }
            if(nonzero<written)throw new AssertionError("Tone disappeared");
        }
        SpeedPcm r=new SpeedPcm();
        short[] out=new short[12];
        r.reset(10);
        eq(r.convert(new short[]{200,-500,900,700},2,out),0);
        r.reset(4);
        eq(r.convert(new short[]{Short.MAX_VALUE,Short.MIN_VALUE,Short.MAX_VALUE,Short.MIN_VALUE},2,out),1);
        eq(out[0],Short.MAX_VALUE);eq(out[1],Short.MIN_VALUE);
        System.out.println("PASS "+comparisons+" fixed-rate stereo samples; 0.5–5×, packet phase/tone, extrema and reset");
    }
}
