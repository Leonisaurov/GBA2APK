package com.gba2apk;

import android.app.Activity;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.os.Bundle;
import android.util.Log;
import android.view.MotionEvent;
import android.view.SurfaceHolder;
import android.view.SurfaceView;
import android.view.View;
import android.widget.TextView;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStream;

public class MainActivity extends Activity {
    static {
        System.loadLibrary("gba2apk");
    }

    public native void nativeInit(byte[] romBytes, String savePath);
    public native void nativeFrame();
    public native void nativeSetInput(int keys);
    public native java.nio.ByteBuffer nativeGetFrameBuffer();
    public native int nativeDrainAudio(byte[] out);
    public native int nativeAudioRate();
    public native void nativeSave(String path);
    public native void nativeLoadSave(String path);
    public native String stringFromJNI();

    private SurfaceView surfaceView;
    private Thread renderThread;
    private Thread audioThread;
    private volatile boolean running = false;
    private Bitmap bitmap;
    private java.nio.ByteBuffer fbBuffer;
    private AudioTrack audioTrack;

    // GBA key bits
    private static final int KEY_A = 1<<0;
    private static final int KEY_B = 1<<1;
    private static final int KEY_SELECT = 1<<2;
    private static final int KEY_START = 1<<3;
    private static final int KEY_RIGHT = 1<<4;
    private static final int KEY_LEFT = 1<<5;
    private static final int KEY_UP = 1<<6;
    private static final int KEY_DOWN = 1<<7;
    private static final int KEY_R = 1<<8;
    private static final int KEY_L = 1<<9;

    private volatile int keys = 0;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        surfaceView = new SurfaceView(this);
        setContentView(surfaceView);

        // Load ROM from assets
        try {
            InputStream is = getAssets().open("rom.gba");
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            byte[] buf = new byte[65536];
            int n;
            while ((n = is.read(buf)) != -1) baos.write(buf, 0, n);
            is.close();
            byte[] rom = baos.toByteArray();
            File sf = new File(getFilesDir(), "firmware.sav");
            nativeInit(rom, sf.getAbsolutePath());
            fbBuffer = nativeGetFrameBuffer();
        } catch (Exception e) {
            Log.e("GBA2APK", "Failed to load ROM", e);
        }

        bitmap = Bitmap.createBitmap(240, 160, Bitmap.Config.RGB_565);
        startAudio();

        surfaceView.getHolder().addCallback(new SurfaceHolder.Callback() {
            public void surfaceCreated(SurfaceHolder holder) {
                running = true;
                renderThread = new Thread(new Runnable() {
                    public void run() {
                        while (running) {
                            nativeSetInput(keys);
                            nativeFrame();
                            if (fbBuffer != null) {
                                fbBuffer.rewind();
                                bitmap.copyPixelsFromBuffer(fbBuffer);
                            }
                            Canvas c = surfaceView.getHolder().lockCanvas();
                            if (c != null) {
                                // scale to screen
                                android.graphics.Rect dst = new android.graphics.Rect(0, 0, c.getWidth(), c.getHeight());
                                c.drawBitmap(bitmap, null, dst, null);
                                surfaceView.getHolder().unlockCanvasAndPost(c);
                            }
                            try { Thread.sleep(16); } catch (InterruptedException e) {}
                        }
                    }
                });
                renderThread.start();
            }
            public void surfaceChanged(SurfaceHolder holder, int format, int w, int h) {}
            public void surfaceDestroyed(SurfaceHolder holder) {
                running = false;
                try { renderThread.join(1000); } catch (InterruptedException e) {}
            }
        });

        // Touch: pad digital a la izquierda; A/B a la derecha;
        // L/R en las esquinas superiores; SELECT/START en la barra inferior central.
        surfaceView.setOnTouchListener(new View.OnTouchListener() {
            public boolean onTouch(View v, MotionEvent e) {
                int action = e.getActionMasked();
                if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) {
                    if (e.getAction() == MotionEvent.ACTION_UP) keys = 0;
                    return true;
                }
                int k = 0;
                int w = v.getWidth(), h = v.getHeight();
                for (int i = 0; i < e.getPointerCount(); i++) {
                    float x = e.getX(i), y = e.getY(i);
                    // hombros: franja superior izquierda/derecha
                    if (y < h * 0.12f) {
                        if (x < w * 0.35f) k |= KEY_L;
                        else if (x > w * 0.65f) k |= KEY_R;
                        continue;
                    }
                    // start/select: franja inferior central
                    if (y > h * 0.88f && x > w * 0.3f && x < w * 0.7f) {
                        k |= (x < w * 0.5f) ? KEY_SELECT : KEY_START;
                        continue;
                    }
                    if (x < w / 2) {
                        // D-pad (mitad izquierda, zona media)
                        float cx = w * 0.25f, cy = h * 0.5f;
                        float dx = x - cx, dy = y - cy;
                        if (Math.abs(dx) > Math.abs(dy)) k |= (dx > 0) ? KEY_RIGHT : KEY_LEFT;
                        else k |= (dy > 0) ? KEY_DOWN : KEY_UP;
                    } else {
                        // A abajo-derecha, B arriba-derecha
                        k |= (y > h * 0.55f) ? KEY_A : KEY_B;
                    }
                }
                keys = k;
                return true;
            }
        });
    }

    private void startAudio() {
        try {
            int rate = nativeAudioRate();
            if (rate < 8000 || rate > 48000) rate = 18120;
            int min = AudioTrack.getMinBufferSize(rate, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT);
            if (min <= 0) min = 4096;
            final int bufSize = min;
            audioTrack = new AudioTrack(AudioManager.STREAM_MUSIC, rate,
                    AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT,
                    min * 2, AudioTrack.MODE_STREAM);
            audioTrack.play();
            final byte[] buf = new byte[bufSize];
            audioThread = new Thread(new Runnable() {
                public void run() {
                    while (running && audioTrack != null) {
                        int n = nativeDrainAudio(buf);
                        if (n > 0) audioTrack.write(buf, 0, n);
                        else {
                            // rellena silencio para mantener el reloj
                            java.util.Arrays.fill(buf, (byte) 0);
                            int quarter = Math.min(buf.length, bufSize / 4);
                            audioTrack.write(buf, 0, quarter);
                        }
                    }
                }
            });
            running = true;
            audioThread.start();
        } catch (Throwable t) {
            Log.e("GBA2APK", "audio init failed", t);
        }
    }

    @Override
    protected void onDestroy() {
        running = false;
        if (audioTrack != null) { try { audioTrack.stop(); audioTrack.release(); } catch (Throwable ignored) {} }
        try { if (renderThread != null) renderThread.join(1000); } catch (InterruptedException e) {}
        super.onDestroy();
    }
}
