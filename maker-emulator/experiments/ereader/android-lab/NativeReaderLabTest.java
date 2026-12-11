package com.gitsnup.mgbaandroid;

import java.io.ByteArrayInputStream;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

final class NativeReaderLabTest {
    private static final ExecutorService core=Executors.newSingleThreadExecutor();
    private static final ExecutorService io=Executors.newSingleThreadExecutor();
    private static final byte[] exact=new byte[1872];
    private static final Thread ui=Thread.currentThread();

    static { exact[0]=2; }
    private static <T> T onCore(Callable<T> handler) throws Exception {
        return core.submit(handler).get(5,TimeUnit.SECONDS);
    }
    private static void check(boolean yes,String context) {
        if (!yes) throw new AssertionError(context);
    }
    private static EReaderImportOwner.Result drain(EReaderImportOwner reader,long session) throws Exception {
        return onCore(() -> reader.drain(bytes->NativeReaderLab.queueAndScan(session,bytes)));
    }
    private static void await(CountDownLatch latch) throws java.io.IOException {
        try {
            if (!latch.await(5,TimeUnit.SECONDS)) throw new java.io.IOException("latch timeout");
        } catch (InterruptedException ex) { throw new java.io.IOException(ex); }
    }
    public static void main(String[] argv) throws Exception {
        try {
            final long retired=onCore(() -> NativeReaderLab.open(true));
            final EReaderImportOwner old=onCore(() -> new EReaderImportOwner(Thread.currentThread()));
            EReaderPickerRequests first = new EReaderPickerRequests(0x7301,0x7315,0x7300);
            EReaderPickerRequests.Request incoming=first.begin(old);
            check(!NativeReaderLab.queueAndScan(retired,exact) && !NativeReaderLab.close(retired),
                  "foreign thread reached the live native session");
            final CountDownLatch reading=new CountDownLatch(1), letFinish=new CountDownLatch(1);
            old.selected(incoming.token,ui,() -> {
                reading.countDown(); await(letFinish); return new ByteArrayInputStream(exact);
            },io);
            await(reading); // close while the document stream cannot finish
            first.retire();
            old.close();
            check(onCore(() -> NativeReaderLab.completed(retired)==0 && NativeReaderLab.close(retired)),
                  "old session not pristine at close");
            final long fresh=onCore(() -> NativeReaderLab.open(true));
            final EReaderImportOwner successor=onCore(() -> new EReaderImportOwner(Thread.currentThread()));
            EReaderPickerRequests second=new EReaderPickerRequests(0x7301,0x7315,first.highestUsed());
            EReaderPickerRequests.Request replacement=second.begin(successor);
            check(retired>0 && fresh>retired && incoming.token==replacement.token &&
                  second.take(incoming.code,successor)==null, "stale UI generation rebound");
            letFinish.countDown();
            io.submit(() -> {}).get(5,TimeUnit.SECONDS);
            check(drain(old,retired)==EReaderImportOwner.Result.NONE,"late read escaped closed owner");
            check(onCore(() -> NativeReaderLab.completed(retired)==-1 &&
                  !NativeReaderLab.queueAndScan(retired,exact) &&
                  !NativeReaderLab.close(retired) && NativeReaderLab.completed(fresh)==0),
                  "stale handle touched fresh native owner");
            check(second.take(replacement.code,successor)==replacement,"fresh result not bound");
            successor.selected(replacement.token,ui,() -> new ByteArrayInputStream(exact),io);
            io.submit(() -> {}).get(5,TimeUnit.SECONDS);
            check(drain(successor,fresh)==EReaderImportOwner.Result.QUEUED,
                  "fresh result did not consume the authored native scan");
            check(drain(successor,fresh)==EReaderImportOwner.Result.NONE &&
                  onCore(() -> !NativeReaderLab.queueAndScan(fresh,exact) &&
                  NativeReaderLab.completed(fresh)==1 && NativeReaderLab.close(fresh)),
                  "duplicate scan or changed save");
            final long ordinary=onCore(() -> NativeReaderLab.open(false));
            check(onCore(() -> !NativeReaderLab.queueAndScan(ordinary,exact) &&
                  NativeReaderLab.completed(ordinary)==0 && NativeReaderLab.close(ordinary)),
                  "ordinary cartridge accepted an e-Reader card");
            System.out.println("PASS real mGBA JNI scan, closed owner/read race, foreign and stale handles, duplicate and ordinary cart refusal");
        } finally {
            io.shutdownNow(); core.shutdownNow();
        }
    }
}
