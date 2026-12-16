package com.gitsnup.mgbaandroid;

import java.util.Arrays;

public final class DirectLinkExactFrameEndTest {
    private static native long open(String path);
    private static native void close(long handle);
    private static native void stepSolo(long handle);
    private static native int frame(long handle);
    private static native void copy(long handle,int[] pixels);
    private static void check(boolean good,String message){
        if(!good)throw new AssertionError(message);
    }
    public static void main(String[] args){
        System.load(args[0]);
        long handle=open(args[1]);
        check(handle!=0,"open authored guest");
        try{
            int[] pixels=new int[240*160], expected=new int[240*160];
            final int sentinel=0x10203040;
            Arrays.fill(pixels,sentinel);
            long generation=0;
            boolean linked=false;
            for(int i=0;i<2_000_000;i++){
                if(!linked&&DirectLinkNative.multi(handle)){
                    check(DirectLinkNative.begin(handle,++generation,0)==1,"attach new generation");
                    check(DirectLinkNative.peer(handle,generation,true),"confirm peer");
                    linked=true;
                }
                if(!linked){stepSolo(handle);continue;}
                int before=frame(handle);
                long result=DirectLinkNative.work(handle,0,1,pixels);
                int after=frame(handle);
                if(result>=DirectLinkOwner.NATIVE_FRAME_END_TAG){
                    check(after==before+1 && result==(DirectLinkOwner.NATIVE_FRAME_END_TAG|after),
                        "combined tag contains exact completed frame");
                    check(!DirectLinkNative.multi(handle),"SIO actually exited multiplayer");
                    copy(handle,expected);
                    check(pixels[0]!=sentinel&&Arrays.equals(pixels,expected),"JNI returned the actual framebuffer");
                    Arrays.fill(pixels,sentinel);
                    check(DirectLinkNative.work(handle,0,1,pixels)==DirectLinkOwner.NATIVE_LOCAL &&
                        frame(handle)==after && pixels[0]==sentinel,
                        "native bridge retired the lease without duplicate delivery or extra step");
                    System.out.println("PASS exact JNI copies all "+pixels.length+
                        " final pixels once, carries frame "+after+", and leaves native solo without advancing");
                    return;
                }
                if(result==DirectLinkOwner.NATIVE_END){
                    check(after==before,"END-only did not hide a completed frame");
                    linked=false;
                }else if(result>=0){
                    check(result==after&&after==before+1,"ordinary JNI frame");
                    Arrays.fill(pixels,sentinel);
                }else{
                    check(result==DirectLinkOwner.NATIVE_YIELD&&after==before,"bounded JNI slice");
                }
            }
            throw new AssertionError("no same-step frame/end collision");
        }finally{close(handle);}
    }
}
