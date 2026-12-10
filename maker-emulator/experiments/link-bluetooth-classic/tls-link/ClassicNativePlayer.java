package com.gitsnup.mgbaandroid;

import android.content.Context;
import java.io.*;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.LockSupport;
import static com.gitsnup.mgbaandroid.DirectLinkHostTest.*;

/** Instrumented synthetic Player only: exact DirectLinkOwner and JNI, no APK feature. */
final class ClassicNativePlayer {
    static long play(Context context,StreamTlsLab tls,boolean host)throws IOException {
        int role=host?0:1;
        try{System.loadLibrary("classic_link_fixture");}
        catch(LinkageError missing){throw new IOException("Native fixture library unavailable");}
        android.util.Log.i("MakerClassicLab",host?"RFCOMM_NATIVE_CORE_STARTED_HOST":"RFCOMM_NATIVE_CORE_STARTED_GUEST");
        File workspace=File.createTempFile("classic-native-","",context.getCacheDir());
        if(!workspace.delete() || !workspace.mkdir())throw new IOException("Cannot isolate fixture files");
        File rom=new File(workspace,"role"+role+".gba");
        long core=0;
        DirectLinkOwner owner=new DirectLinkOwner();
        try {
            try(InputStream in=context.getAssets().open("classic-role"+role+".gba");OutputStream out=new FileOutputStream(rom)){
                byte[] buf=new byte[4096];int len;
                while((len=in.read(buf))!=-1)out.write(buf,0,len);
            }
            core=open(rom.getAbsolutePath());
            if(core==0)throw new IOException("Synthetic fixture failed to open");
            ClassicAsyncChannel channel=new ClassicAsyncChannel(tls);
            try{
                if(!owner.start(core,role,channel) || stateSave(core)!=5 || stateLoad(core)!=5)
                    throw new IOException("Cable owner failed to start");
                int[] pixels=new int[LEN];
                long start=System.nanoTime(),deadline=start+TimeUnit.SECONDS.toNanos(20),next=start;
                int displayed=0;
                while(System.nanoTime()<deadline){
                    long now=System.nanoTime();
                    int rendered=owner.render(core,0,pixels,TimeUnit.NANOSECONDS.toMillis(now-start));
                    if(rendered==DirectLinkOwner.SOLO)throw new IOException("Cable ended before native fixture completed");
                    if(stat(core,4)!=0)throw new IOException("Native fixture detected mismatched cable word");
                    if(stat(core,7)==1){
                        if(stat(core,1)!=1 || stat(core,2)!=8 || stat(core,6)!=255 || displayed<15 ||
                           read(core,0x0e000008,1)!=(host?0x62:0xae) || read(core,0x0e00000c,1)!=0x13)
                            throw new IOException("Native frame, serial or SRAM acceptance missing");
                        long us=TimeUnit.NANOSECONDS.toMicros(System.nanoTime()-start);
                        // Host closes only after a guard interval allowing the peer to
                        // consume its final frame; compatibility is gated by two results.
                        LockSupport.parkNanos(TimeUnit.MILLISECONDS.toNanos(500));
                        owner.stop();
                        if(frameSolo(core,0,pixels)<0 || stateSave(core)!=0)
                            throw new IOException("Solo mode or state save not restored");
                        return us;
                    }
                    if(rendered>=0){
                        displayed++;
                        next=Math.max(next+16_742_706L,System.nanoTime());
                        LockSupport.parkNanos(Math.max(0,next-System.nanoTime()));
                    }else LockSupport.parkNanos(500_000L);
                }
                throw new IOException("Native synthetic frame deadline");
            }finally{owner.stop();channel.close();}
        }finally{
            if(core!=0)close(core);
            File[] output=workspace.listFiles();
            if(output!=null)for(File f:output)f.delete();
            workspace.delete();
        }
    }
    private static int stat(long core,int field){return read(core,BASE+4*field,4);}
    private ClassicNativePlayer(){}
}
