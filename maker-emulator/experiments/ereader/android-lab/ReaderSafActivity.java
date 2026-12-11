package com.gitsnup.mgbaandroid;

import android.app.Activity;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.HandlerThread;
import android.provider.MediaStore;
import android.util.Log;
import android.widget.Button;
import android.widget.LinearLayout;
import java.io.IOException;
import java.io.OutputStream;
import java.security.MessageDigest;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Disposable Android harness, never included in the Maker or Player build. */
public final class ReaderSafActivity extends Activity {
    private static final String TAG = "EReaderSafLab";
    private static final String NAME = "gba2apk-saf-qa-dots.raw";
    private static final int FIRST = 0x7301;
    private static final java.util.concurrent.atomic.AtomicBoolean fixtureStarted=
        new java.util.concurrent.atomic.AtomicBoolean();
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private HandlerThread core;
    private Handler coreHandler;
    private long nativeSession; // emulation-owner thread only
    private EReaderImportOwner owner;
    private EReaderPlayerBoundary player;
    private EReaderPickerRequests requests;
    private int generation;
    // A real successful DocumentsUI callback, deliberately delivered to the
    // adapter one Activity later by the lab. Never persisted or shared.
    private boolean recreateAfterResult, heldRecreationUsed;
    private static Pending pendingForRecreatedActivity;

    private static final class Pending {
        final int generation, request, result;
        final Intent data;
        Pending(int generation, int request, int result, Intent data) {
            this.generation=generation; this.request=request; this.result=result; this.data=data;
        }
    }
    private static void marker(String text) { Log.i(TAG,text); }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        generation = state == null ? 1 : state.getInt("generation") + 1;
        heldRecreationUsed=state!=null && state.getBoolean("heldRecreationUsed");
        requests = new EReaderPickerRequests(FIRST, FIRST+20,
                state == null ? FIRST-1 : state.getInt("highest"));
        core = new HandlerThread("DisposableReaderQueue");
        core.start();
        coreHandler = new Handler(core.getLooper());
        coreHandler.post(() -> {
            nativeSession=NativeReaderLab.open(true);
            if (nativeSession==0) throw new IllegalStateException("native session unavailable");
            marker("NATIVE_OPEN "+generation+" "+nativeSession);
        });
        owner = new EReaderImportOwner(core);
        player = new EReaderPlayerBoundary(owner);
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setPadding(30,100,30,30);
        Button fixture = new Button(this);
        fixture.setText("Create synthetic dots");
        fixture.setAllCaps(false);
        fixture.setEnabled(!fixtureStarted.get());
        fixture.setOnClickListener(v -> {
            if (!fixtureStarted.compareAndSet(false,true)) return;
            v.setEnabled(false);
            io.execute(this::createFixture);
        });
        Button picker = new Button(this);
        picker.setText("Open dot picker");
        picker.setAllCaps(false);
        picker.setOnClickListener(v -> launch(false));
        Button delayedPicker = new Button(this);
        delayedPicker.setText("Open then recreate host");
        delayedPicker.setAllCaps(false);
        delayedPicker.setEnabled(!heldRecreationUsed && pendingForRecreatedActivity==null);
        delayedPicker.setOnClickListener(v -> launch(true));
        layout.addView(fixture);
        layout.addView(picker);
        layout.addView(delayedPicker);
        Button finish = new Button(this);
        finish.setText("Close lab core");
        finish.setAllCaps(false);
        finish.setOnClickListener(v -> finish());
        layout.addView(finish);
        setContentView(layout);
        marker("CREATE "+generation+" "+requests.highestUsed()+" "+owner.state());
        if (pendingForRecreatedActivity != null) {
            Pending pending = pendingForRecreatedActivity;
            pendingForRecreatedActivity = null;
            if (generation!=pending.generation+1 || requests.highestUsed()!=pending.request)
                throw new IllegalStateException("wrong recreated request");
            heldRecreationUsed=true;
            dispatchResult(pending.request,pending.result,pending.data);
        }
    }

    private void launch(boolean delayed) {
        if (!ExperimentalEReaderSaf.launch(this,requests,owner,player)) {
            marker("LAUNCH_REFUSED "+generation);
            return;
        }
        recreateAfterResult = delayed;
        marker("LAUNCHED "+generation+" "+requests.highestUsed());
    }

    private void createFixture() {
        // Known synthetic verifier input. This demonstrates framing and byte
        // handoff, not card protocol fidelity; no device data is read.
        byte[] bytes = new byte[EReaderRaw.SHORT];
        bytes[0] = 2;
        Uri row = null;
        try {
            ContentValues values = new ContentValues();
            values.put(MediaStore.MediaColumns.DISPLAY_NAME,NAME);
            values.put(MediaStore.MediaColumns.MIME_TYPE,"application/octet-stream");
            values.put(MediaStore.MediaColumns.RELATIVE_PATH,Environment.DIRECTORY_DOWNLOADS+"/");
            values.put(MediaStore.MediaColumns.IS_PENDING,1);
            row=getContentResolver().insert(MediaStore.Downloads.getContentUri("external_primary"),values);
            if (row==null) throw new IOException("Downloads insert failed");
            try (OutputStream out=getContentResolver().openOutputStream(row,"w")) {
                if(out==null)throw new IOException("fixture open failed");
                out.write(bytes);
            }
            values.clear();
            values.put(MediaStore.MediaColumns.IS_PENDING,0);
            if (getContentResolver().update(row,values,null,null)!=1) throw new IOException("publish failed");
            marker("FIXTURE_READY");
        } catch (IOException | RuntimeException ex) {
            if(row!=null)getContentResolver().delete(row,null,null);
            marker("FIXTURE_FAILED "+ex.getClass().getSimpleName());
        }
    }

    @Override public void onActivityResult(int request,int result,Intent data) {
        super.onActivityResult(request,result,data);
        if (recreateAfterResult && request==requests.highestUsed()) {
            recreateAfterResult = false;
            if (result!=RESULT_OK || data==null || data.getData()==null)
                throw new IllegalStateException("expected a real selected document");
            heldRecreationUsed=true;
            pendingForRecreatedActivity = new Pending(generation,request,result,data);
            marker("CAPTURED_BEFORE_RECREATE "+generation+" "+request);
            recreate();
            return;
        }
        dispatchResult(request,result,data);
    }

    private void dispatchResult(int request,int result,Intent data) {
        boolean accepted=ExperimentalEReaderSaf.onResult(this,request,result,data,requests,owner,player,io);
        marker("RESULT "+generation+" "+request+" "+result+" "+accepted+" "+(data!=null&&data.getData()!=null));
        if (!accepted) return;
        if (result==RESULT_CANCELED) {
            marker("CANCEL_IDLE "+generation+" "+owner.state());
            return;
        }
        Handler target = coreHandler;
        target.post(new Runnable() {
            int count;
            @Override public void run() {
                EReaderImportOwner.Result status=player.drain(bytes -> {
                    try {
                        StringBuilder hash = new StringBuilder();
                        for (byte b : MessageDigest.getInstance("SHA-256").digest(bytes))
                            hash.append(String.format(java.util.Locale.ROOT,"%02x",b&255));
                        if (!NativeReaderLab.queueAndScan(nativeSession,bytes)) return false;
                        if (NativeReaderLab.completed(nativeSession)!=1)
                            throw new AssertionError("wrong native completion count");
                        marker("NATIVE_SCANNED "+generation+" "+request+" "+bytes.length+" "+hash);
                        return true;
                    } catch (java.security.NoSuchAlgorithmException ex) {
                        throw new AssertionError(ex);
                    }
                });
                if (status==EReaderImportOwner.Result.NONE && ++count < 100) {
                    target.postDelayed(this,100);
                } else {
                    marker("DRAIN_DONE "+generation+" "+request+" "+status);
                }
            }
        });
    }
    @Override protected void onSaveInstanceState(Bundle state) {
        state.putInt("highest",requests.highestUsed());
        state.putInt("generation",generation);
        state.putBoolean("heldRecreationUsed",heldRecreationUsed);
        super.onSaveInstanceState(state);
    }
    @Override protected void onResume() {
        super.onResume();
        player.foreground(true);
    }
    @Override protected void onPause() {
        player.foreground(false);
        super.onPause();
    }
    @Override protected void onDestroy() {
        requests.retire();
        player.close();
        io.shutdownNow();
        coreHandler.post(() -> {
            int count=NativeReaderLab.completed(nativeSession);
            if (count<0 || !NativeReaderLab.close(nativeSession))
                throw new IllegalStateException("native owner close changed save state");
            if (NativeReaderLab.completed(nativeSession)!=-1)
                throw new AssertionError("closed native session stayed addressable");
            nativeSession=0;
            marker("NATIVE_CLOSED "+generation+" "+count);
        });
        core.quitSafely();
        marker("DESTROY "+generation+" "+requests.highestUsed());
        super.onDestroy();
    }
}
