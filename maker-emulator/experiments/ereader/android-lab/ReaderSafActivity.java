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
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private HandlerThread core;
    private EReaderImportOwner owner;
    private EReaderPickerRequests requests;
    private int generation;
    // A real successful DocumentsUI callback, deliberately delivered to the
    // adapter one Activity later by the lab. Never persisted or shared.
    private boolean recreateAfterResult;
    private static Pending pendingForRecreatedActivity;

    private static final class Pending {
        final int request, result;
        final Intent data;
        Pending(int request, int result, Intent data) {
            this.request=request; this.result=result; this.data=data;
        }
    }
    private static void marker(String text) { Log.i(TAG,text); }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        generation = state == null ? 1 : state.getInt("generation") + 1;
        requests = new EReaderPickerRequests(FIRST, FIRST+20,
                state == null ? FIRST-1 : state.getInt("highest"));
        core = new HandlerThread("DisposableReaderQueue");
        core.start();
        owner = new EReaderImportOwner(core);
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setPadding(30,100,30,30);
        Button fixture = new Button(this);
        fixture.setText("Create synthetic dots");
        fixture.setAllCaps(false);
        fixture.setEnabled(generation == 1);
        fixture.setOnClickListener(v -> {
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
        delayedPicker.setEnabled(generation == 1);
        delayedPicker.setOnClickListener(v -> launch(true));
        layout.addView(fixture);
        layout.addView(picker);
        layout.addView(delayedPicker);
        setContentView(layout);
        marker("CREATE "+generation+" "+requests.highestUsed()+" "+owner.state());
        if (generation == 2 && pendingForRecreatedActivity != null) {
            Pending pending = pendingForRecreatedActivity;
            pendingForRecreatedActivity = null;
            if (requests.highestUsed() != pending.request)
                throw new IllegalStateException("wrong recreated request");
            dispatchResult(pending.request,pending.result,pending.data);
        }
    }

    private void launch(boolean delayed) {
        if (!ExperimentalEReaderSaf.launch(this,requests,owner)) {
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
        for (int i=0;i<bytes.length;i++) bytes[i]=(byte)(17+29*i);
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
            pendingForRecreatedActivity = new Pending(request,result,data);
            marker("CAPTURED_BEFORE_RECREATE "+generation+" "+request);
            recreate();
            return;
        }
        dispatchResult(request,result,data);
    }

    private void dispatchResult(int request,int result,Intent data) {
        boolean accepted=ExperimentalEReaderSaf.onResult(this,request,result,data,requests,owner,io);
        marker("RESULT "+generation+" "+request+" "+result+" "+accepted+" "+(data!=null&&data.getData()!=null));
        if (!accepted) return;
        if (result==RESULT_CANCELED) {
            marker("CANCEL_IDLE "+generation+" "+owner.state());
            return;
        }
        Handler target = new Handler(core.getLooper());
        target.post(new Runnable() {
            int count;
            @Override public void run() {
                EReaderImportOwner.Result status=owner.drain(bytes -> {
                    try {
                        StringBuilder hash = new StringBuilder();
                        for (byte b : MessageDigest.getInstance("SHA-256").digest(bytes))
                            hash.append(String.format(java.util.Locale.ROOT,"%02x",b&255));
                        marker("QUEUED "+generation+" "+request+" "+bytes.length+" "+hash);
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
        super.onSaveInstanceState(state);
    }
    @Override protected void onDestroy() {
        requests.retire();
        owner.close();
        io.shutdownNow();
        core.quitSafely();
        marker("DESTROY "+generation+" "+requests.highestUsed());
        super.onDestroy();
    }
}
