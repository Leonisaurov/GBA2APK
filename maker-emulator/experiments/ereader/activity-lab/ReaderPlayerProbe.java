package com.gitsnup.mgbaandroid;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Intent;
import android.os.Bundle;
import android.os.SystemClock;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.BooleanSupplier;

/** Android test entry only; actual DirectActivity and its actual Direct core. */
public final class ReaderPlayerProbe extends Instrumentation {
    @Override public void onCreate(Bundle args) {
        super.onCreate(args);
        start();
    }
    private static void waitFor(BooleanSupplier condition,String label) {
        long end=SystemClock.uptimeMillis()+10_000;
        while(!condition.getAsBoolean()&&SystemClock.uptimeMillis()<end)
            SystemClock.sleep(25);
        if(!condition.getAsBoolean())throw new AssertionError(label);
    }
    private static void await(CountDownLatch latch,String label) throws InterruptedException {
        if(!latch.await(15,TimeUnit.SECONDS))throw new AssertionError(label);
    }
    private static ByteArrayInputStream strip() {
        byte[] bytes=new byte[1872];
        bytes[0]=2;
        return new ByteArrayInputStream(bytes);
    }
    private Executor loggedRead(CountDownLatch finished) {
        return task->new Thread(()->{try{task.run();}finally{finished.countDown();}},
                "ReaderInstrumentedIo").start();
    }
    private void testRetiredDelivery(DirectActivity old,Intent launch) throws InterruptedException {
        CountDownLatch midRead=new CountDownLatch(1),release=new CountDownLatch(1),readDone=new CountDownLatch(1);
        AtomicBoolean admitted=new AtomicBoolean();
        AtomicInteger reads=new AtomicInteger(), closes=new AtomicInteger();
        try{
            byte[] stripe=new byte[1872]; stripe[0]=2;
            runOnMainSync(()->admitted.set(old.labReaderStartRead(()->new ByteArrayInputStream(stripe){
                @Override public synchronized int read(byte[] bytes,int off,int count) {
                    if(reads.incrementAndGet()==2) {
                        midRead.countDown();
                        try{await(release,"test did not release old I/O");}
                        catch(InterruptedException ex){Thread.currentThread().interrupt();throw new AssertionError(ex);}
                    }
                    return super.read(bytes,off,Math.min(count,1000));
                }
                @Override public void close(){closes.incrementAndGet();}
            },loggedRead(readDone))));
            if(!admitted.get())throw new AssertionError("old request did not enter the real Activity handoff");
            await(midRead,"old stream not blocked after first chunk");
            if(old.labReaderImportState()!=EReaderImportOwner.State.READING)
                throw new AssertionError("old read not blocked in READING");
            runOnMainSync(old::finish);
            waitFor(old::labReaderCoreClosed,"old Player native core not closed");
            if(old.labReaderImportState()!=EReaderImportOwner.State.CLOSED)
                throw new AssertionError("old Player handoff not retired");
            DirectActivity fresh=(DirectActivity)startActivitySync(launch);
            if(fresh==old)throw new AssertionError("Player Activity was not replaced");
            waitFor(()->fresh.labReaderFrames()>=2,"new Player native core not rendering");
            release.countDown();
            await(readDone,"old I/O did not complete");
            if(reads.get()!=2 || closes.get()!=1)
                throw new AssertionError("retired stream continued reading or did not close exactly once");
            int seen=fresh.labReaderFrames();
            waitFor(()->fresh.labReaderFrames()>=seen+2,"replacement stopped rendering");
            if(old.labReaderImportState()!=EReaderImportOwner.State.CLOSED ||
               fresh.labReaderImportState()!=EReaderImportOwner.State.IDLE ||
               old.labReaderNativeOffers()!=0 || fresh.labReaderNativeOffers()!=0)
                throw new AssertionError("late read crossed an Activity or native core generation");
            CountDownLatch freshDone=new CountDownLatch(1);
            runOnMainSync(()->admitted.set(fresh.labReaderStartRead(ReaderPlayerProbe::strip,loggedRead(freshDone))));
            if(!admitted.get())throw new AssertionError("new Player refused its own read");
            await(freshDone,"new Player I/O did not complete");
            waitFor(()->fresh.labReaderNativeSuccess()==1,"new read did not queue on replacement native core");
            if(fresh.labReaderNativeOffers()!=1 || old.labReaderNativeOffers()!=0)
                throw new AssertionError("native admission was not exact-once");
            runOnMainSync(fresh::finish);
            waitFor(fresh::labReaderCoreClosed,"new Player native core not closed");
        }finally{release.countDown();}
    }

    @Override public void onStart() {
        Bundle report=new Bundle();
        try{
            Intent launch=new Intent(getTargetContext(),DirectActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            DirectActivity player=(DirectActivity)startActivitySync(launch);
            waitFor(()->player.labReaderFrames()>=2,"native Activity never published solo frames");
            AtomicBoolean queued=new AtomicBoolean();
            runOnMainSync(()->queued.set(player.labReaderExercise()));
            if(!queued.get())throw new AssertionError("Activity rejected fixture exercise");
            waitFor(()->player.labReaderResult()!=-2,"native owner exercise did not return");
            if(player.labReaderResult()!=1)throw new AssertionError("native owner refused exercise");
            int after=player.labReaderFrames();
            waitFor(()->player.labReaderFrames()>=after+2,"ordinary Activity frames did not resume");
            testRetiredDelivery(player,launch);
            report.putString("maker_reader_activity","EREADER_DIRECT_ACTIVITY_ACTIVE_SCAN_OK");
            report.putString("maker_reader_retirement","EREADER_DIRECT_ACTIVITY_RETIRED_STREAM_OK");
            finish(Activity.RESULT_OK,report);
        }catch(Exception|AssertionError error){
            report.putString("maker_reader_activity_error",error.toString());
            finish(Activity.RESULT_CANCELED,report);
        }
    }
}
