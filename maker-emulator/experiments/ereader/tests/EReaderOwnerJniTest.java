package com.gitsnup.mgbaandroid;

import java.io.ByteArrayInputStream;
import java.util.concurrent.FutureTask;
import java.util.concurrent.Executor;

public final class EReaderOwnerJniTest {
    private static native void open(boolean reader);
    private static native boolean offer(byte[] bytes);
    private static native void expectBus(int phase);
    private static native void close();

    private static void check(boolean result){if(!result)throw new AssertionError();}
    private static byte[] strip(int length,int marker){byte[] out=new byte[length];out[0]=(byte)marker;return out;}
    private static void submit(EReaderImportOwner owner,byte[] raw,boolean cancel)throws Exception{
        submit(owner,()->new ByteArrayInputStream(raw),cancel);
    }
    private static void submit(EReaderImportOwner owner,EReaderImportOwner.Open source,boolean cancel)throws Exception{
        long ticket=owner.beginPicker();check(ticket!=0);
        Executor io=run->{
            FutureTask<Void> done=new FutureTask<>(run,null);
            Thread t=new Thread(done,"private e-Reader read");t.start();
            try{done.get();}catch(Exception e){throw new AssertionError(e);}
        };
        owner.selected(ticket,Thread.currentThread(),source,io);
        if(cancel)owner.cancel(ticket);
    }
    private static EReaderImportOwner.Result drain(EReaderImportOwner owner){return owner.drain(EReaderOwnerJniTest::offer);}
    public static void main(String[] args)throws Exception{
        System.load(args[0]);
        byte[] a=strip(1872,2),b=strip(2912,4);
        EReaderImportOwner owner=new EReaderImportOwner(Thread.currentThread());
        open(false);
        submit(owner,a,false);check(drain(owner)==EReaderImportOwner.Result.CORE_REFUSED);expectBus(0);close();
        open(true);
        submit(owner,a,true);check(drain(owner)==EReaderImportOwner.Result.NONE);expectBus(0);
        submit(owner,()->{throw new IllegalArgumentException("provider rejected URI");},false);
        check(drain(owner)==EReaderImportOwner.Result.READ_FAILED);expectBus(0);
        check(!offer(new byte[1872])&&!offer(strip(2913,2)));
        FutureTask<Boolean> foreign=new FutureTask<>(()->offer(a));
        new Thread(foreign).start();
        check(!foreign.get());expectBus(0);
        submit(owner,a,false);check(drain(owner)==EReaderImportOwner.Result.QUEUED);a[0]=0;
        submit(owner,b,false);check(drain(owner)==EReaderImportOwner.Result.CORE_REFUSED);expectBus(1);
        submit(owner,b,false);check(drain(owner)==EReaderImportOwner.Result.QUEUED);b[0]=0;
        expectBus(2);
        owner.close();close();
        open(true);expectBus(0);check(drain(owner)==EReaderImportOwner.Result.NONE);close();
        System.out.println("PASS local Java import → JNI → two native e-Reader scans, provider retry, close/cancel and Flash parity");
    }
}
