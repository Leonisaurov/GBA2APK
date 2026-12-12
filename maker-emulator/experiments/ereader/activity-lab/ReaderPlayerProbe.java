package com.gitsnup.mgbaandroid;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Intent;
import android.os.Bundle;
import android.os.SystemClock;
import java.util.concurrent.atomic.AtomicBoolean;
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
            runOnMainSync(player::finish);
            report.putString("maker_reader_activity","EREADER_DIRECT_ACTIVITY_ACTIVE_SCAN_OK");
            finish(Activity.RESULT_OK,report);
        }catch(Exception|AssertionError error){
            report.putString("maker_reader_activity_error",error.toString());
            finish(Activity.RESULT_CANCELED,report);
        }
    }
}
