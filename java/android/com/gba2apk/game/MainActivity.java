package com.gba2apk.game;

import android.app.Activity;
import android.os.Bundle;
import android.content.Context;
import android.graphics.*;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioTrack;
import android.util.AtomicFile;
import android.view.*;
import android.widget.TextView;
import java.io.*;
import java.util.Arrays;
import java.util.concurrent.*;

public final class MainActivity extends Activity {
    private Game game;
    private GameView view;
    private AtomicFile saveFile;
    private ScheduledExecutorService worker;
    private ScheduledFuture<?> ticks;
    private AudioTrack sound;
    private final short[] pcm = new short[1024];
    private byte[] durable;
    private int activeRate;

    private static byte[] read(InputStream in) throws IOException {
        try (InputStream src=in; ByteArrayOutputStream out=new ByteArrayOutputStream()) {
            byte[] b=new byte[8192];int n;
            while((n=src.read(b))!=-1){
                if(out.size()+n>32*1024*1024)throw new IOException("Archivo demasiado grande");
                out.write(b,0,n);
            }
            return out.toByteArray();
        }
    }
    @Override public void onCreate(Bundle state){
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().getDecorView().setSystemUiVisibility(
            View.SYSTEM_UI_FLAG_FULLSCREEN|View.SYSTEM_UI_FLAG_HIDE_NAVIGATION|
            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
        try{
            game=new Game(Program.NO_CARTRIDGE?new byte[0]:read(getAssets().open("rom.gba")),
                new Game.AudioResources(){
                    public InputStream open(String name)throws IOException{return getAssets().open(name);}
                });
            saveFile=new AtomicFile(new File(getFilesDir(),Program.ROM_SHA256+".sav"));
            try{game.loadSave(read(saveFile.openRead()));}
            catch(FileNotFoundException initial){/* fresh game */}
            catch(IOException|IllegalArgumentException bad){android.util.Log.w("GBA2APK","Guardado inválido",bad);}
            durable=game.save();
            view=new GameView(this);setContentView(view);
            worker=Executors.newSingleThreadScheduledExecutor();
        }catch(Exception e){
            TextView v=new TextView(this);v.setText("No se pudo abrir el juego: "+e.getMessage());
            setContentView(v);
        }
    }
    @Override public void onResume(){
        super.onResume();if(worker==null)return;
        ticks=worker.scheduleWithFixedDelay(new Runnable(){
            long next=System.nanoTime();
            @Override public void run(){
                long now=System.nanoTime();
                if(now<next)return;
                next+=16_742_706L;
                if(now-next>50_000_000L)next=now+16_742_706L;
                try{
                    game.keys(view.mask);game.stepFrame(700000);
                    view.pixels=game.pixels();view.postInvalidate();
                    playAudio();
                    if(game.frames()%300==0) persist();
                }catch(RuntimeException ex){
                    view.error=ex.getMessage();view.postInvalidate();
                    throw ex; // Scheduled executor stops retrying the invalid block.
                }
            }
        },0,2,TimeUnit.MILLISECONDS);
    }
    private void playAudio(){
        int n=game.drainAudio(pcm);if(n==0)return;
        int rate=game.audioRate();
        if(rate<4000||rate>48000)return;
        if(sound==null||activeRate!=rate){
            releaseSound();
            int size=AudioTrack.getMinBufferSize(rate,AudioFormat.CHANNEL_OUT_MONO,AudioFormat.ENCODING_PCM_16BIT);
            try{
                sound=new AudioTrack.Builder().setAudioAttributes(new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_GAME).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
                    .setAudioFormat(new AudioFormat.Builder().setSampleRate(rate)
                        .setEncoding(AudioFormat.ENCODING_PCM_16BIT).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
                    .setBufferSizeInBytes(Math.max(4096,size)).build();
                sound.play();activeRate=rate;
            }catch(RuntimeException fail){releaseSound();return;}
        }
        if(sound!=null)sound.write(pcm,0,n,AudioTrack.WRITE_NON_BLOCKING);
    }
    private void releaseSound(){if(sound!=null){sound.release();sound=null;}activeRate=0;}
    private void persist(){
        byte[] latest=game.save();if(Arrays.equals(latest,durable))return;
        FileOutputStream out=null;
        try{out=saveFile.startWrite();out.write(latest);saveFile.finishWrite(out);durable=latest;}
        catch(IOException e){if(out!=null)saveFile.failWrite(out);android.util.Log.w("GBA2APK","No se pudo guardar",e);}
    }
    @Override public void onPause(){
        if(view!=null)view.clear();
        if(ticks!=null)ticks.cancel(false);
        if(worker!=null)worker.submit(new Runnable(){ public void run(){persist();releaseSound();} });
        super.onPause();
    }
    @Override public void onDestroy(){if(worker!=null)worker.shutdown();super.onDestroy();}

    private static final class GameView extends View {
        final TouchKeys controls=new TouchKeys();
        final Bitmap bitmap=Bitmap.createBitmap(Game.W,Game.H,Bitmap.Config.ARGB_8888);
        final Paint fill=new Paint(Paint.ANTI_ALIAS_FLAG);
        final Paint image=new Paint();
        final RectF screen=new RectF();
        volatile int mask;
        volatile int[] pixels;
        volatile String error;
        GameView(Context ctx){super(ctx);setFocusable(true);setFocusableInTouchMode(true);
            setContentDescription("Juego GBA con botones táctiles: cruceta, A, B, L, R, Start y Select");
        }
        void clear(){controls.clear();mask=0;invalidate();}
        @Override protected void onDraw(Canvas c){
            c.drawColor(0xff141b26);
            int[] p=pixels;
            if(p!=null){
                bitmap.setPixels(p,0,Game.W,0,0,Game.W,Game.H);
                float zoom=Math.min(getWidth()*.54f/Game.W,getHeight()*.80f/Game.H);
                float w=Game.W*zoom,h=Game.H*zoom,x=(getWidth()-w)*.5f,y=(getHeight()*.43f)-h*.5f;
                screen.set(x,y,x+w,y+h);c.drawBitmap(bitmap,null,screen,image);
            }
            c.save();c.scale(getWidth()/1000f,getHeight()/500f);
            for(int i=0;i<TouchKeys.MASK.length;i++){
                int[] z=TouchKeys.ZONES[i];boolean held=(mask&TouchKeys.MASK[i])!=0;
                fill.setColor(held?0xff69b7a9:0xff29374c);c.drawCircle(z[0],z[1],z[2],fill);
                fill.setTextAlign(Paint.Align.CENTER);fill.setTextSize(i>=8?18:29);
                fill.setColor(held?0xff11212c:0xffe5edf6);c.drawText(TouchKeys.LABEL[i],z[0],z[1]+9,fill);
            }
            if(error!=null){
                fill.setTextAlign(Paint.Align.CENTER);fill.setTextSize(18);fill.setColor(0xffffcf83);
                String msg=error.length()>120?error.substring(0,120):error;c.drawText(msg,500,24,fill);
            }
            c.restore();
        }
        @Override public boolean onTouchEvent(MotionEvent e){
            int action=e.getActionMasked();
            if(action==MotionEvent.ACTION_CANCEL){clear();return true;}
            for(int i=0;i<e.getPointerCount();i++){
                boolean leaving=(action==MotionEvent.ACTION_UP||action==MotionEvent.ACTION_POINTER_UP)&&i==e.getActionIndex();
                controls.touch(e.getPointerId(i),e.getX(i),e.getY(i),getWidth(),getHeight(),!leaving);
            }
            mask=controls.mask();postInvalidate();return true;
        }
    }
}
