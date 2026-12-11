package com.gitsnup.mgbaandroid;

import java.io.File;
import java.util.function.Consumer;

/** Fixture only: the exact three public JNI symbols, not the shipping Activity. */
public final class DirectActivity {
    private DirectActivity() {}
    private static native long nativeOpen(String path);
    private static native int nativeFrame(long p,int keys,int[] pixels);
    private static native void nativeClose(long p);

    public static boolean boot(File staged,Consumer<String> stage) {
        try{
            System.loadLibrary("main");
            stage.accept("NATIVE_LOAD");
            long core=nativeOpen(staged.getAbsolutePath());
            if(core==0)return false;
            stage.accept("NATIVE_OPEN");
            boolean advanced;
            try{
                int[] pixels=new int[240*160];
                final int first=nativeFrame(core,0,pixels), second=nativeFrame(core,0,pixels);
                advanced=first>=0 && second==first+1;
                if(advanced)stage.accept("NATIVE_FRAME");
            }finally{
                nativeClose(core);
                stage.accept("NATIVE_CLOSED");
            }
            return advanced;
        }catch(LinkageError|RuntimeException denied){return false;}
    }
}
