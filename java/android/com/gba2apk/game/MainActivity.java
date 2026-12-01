package com.gba2apk.game;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.bluetooth.BluetoothDevice;
import android.content.Intent;
import android.content.DialogInterface;
import android.content.pm.PackageManager;
import android.provider.Settings;
import android.os.Bundle;
import android.content.Context;
import android.graphics.*;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioTrack;
import android.util.AtomicFile;
import android.view.*;
import android.widget.TextView;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.Toast;
import java.io.*;
import java.util.Arrays;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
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
    private static final int LINK_PERMISSION=7213;
    private boolean foreground,requestingBluetooth;
    private Button linkButton;
    private final ExecutorService linkOpen=Executors.newSingleThreadExecutor();
    private final ExecutorService linkClose=Executors.newSingleThreadExecutor();
    private LinkAttempt opening; // Activity UI thread
    private volatile LinkMailbox connected; // I/O workers never mutate Game
    private LinkMailbox gameLink; // game executor only

    interface LinkOpener { LinkConnection open(LinkAttempt attempt)throws IOException; }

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
            view=new GameView(this);
            FrameLayout container=new FrameLayout(this);
            container.addView(view);
            linkButton=new Button(this);linkButton.setText("Enlace");
            linkButton.setOnClickListener(new View.OnClickListener(){public void onClick(View v){showLinkMenu();}});
            FrameLayout.LayoutParams top=new FrameLayout.LayoutParams(-2,-2,Gravity.TOP|Gravity.END);
            container.addView(linkButton,top);
            setContentView(container);
            worker=Executors.newSingleThreadScheduledExecutor();
        }catch(Exception e){
            TextView v=new TextView(this);v.setText("No se pudo abrir el juego: "+e.getMessage());
            setContentView(v);
        }
    }
    @Override public void onResume(){
        super.onResume();foreground=true;if(worker==null)return;
        ticks=worker.scheduleWithFixedDelay(new Runnable(){
            long next=System.nanoTime();
            @Override public void run(){
                long now=System.nanoTime();
                if(now<next)return;
                next+=16_742_706L;
                if(now-next>50_000_000L)next=now+16_742_706L;
                try{
                    LinkMailbox link=connected;
                    if(link!=null&&!link.isOpen())linkLost(link);
                    game.keys(view.mask);game.stepFrame(700000);
                    if(gameLink!=null&&!game.multiplayerSessionLive())linkLost(gameLink);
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
    private void notice(String text){Toast.makeText(this,text,Toast.LENGTH_LONG).show();}
    private void linkLost(LinkMailbox link){
        runOnUiThread(new Runnable(){public void run(){
            if(connected==link){stopLink();notice("La conexión o sesión de enlace terminó.");}
        }});
    }

    private void showLinkMenu(){
        String[] labels={"Anfitrión Bluetooth","Invitado Bluetooth","Diagnóstico Bluetooth","Ajustes Bluetooth","Cancelar o desconectar"};
        new AlertDialog.Builder(this).setTitle("Enlace entre juegos · experimental")
            .setItems(labels,new DialogInterface.OnClickListener(){public void onClick(DialogInterface dialog,int index){
                if(index==0||index==1)chooseBluetooth(index==1);
                else if(index==2)diagnoseBluetooth();
                else if(index==3)openBluetoothSettings();
                else{stopLink();notice("Enlace cancelado.");}
            }}).setNegativeButton("Cerrar",null).show();
    }
    private BluetoothLink.State bluetoothState(){
        try{return BluetoothLink.state(this);}
        catch(SecurityException denied){return BluetoothLink.State.PERMISSION;}
    }
    private void diagnoseBluetooth(){
        BluetoothLink.State state=bluetoothState();
        String description;
        switch(state){
            case NO_RADIO:description="Este equipo no ofrece Bluetooth clásico.";break;
            case PERMISSION:description="Falta permiso de dispositivos cercanos. La app no abrirá un socket Bluetooth sin él.";break;
            case DISABLED:description="La radio Bluetooth está apagada.";break;
            case NO_PAIRED_DEVICES:description="No hay dispositivos emparejados. Empareja ambos teléfonos en Ajustes.";break;
            default:description="Radio activa y al menos un dispositivo emparejado. Esto no comprueba recepción ni una partida.";
        }
        new AlertDialog.Builder(this).setTitle("Diagnóstico Bluetooth").setMessage(description)
            .setPositiveButton("Cerrar",null)
            .setNeutralButton("Ajustes",new DialogInterface.OnClickListener(){public void onClick(DialogInterface d,int w){openBluetoothSettings();}}).show();
    }
    private void openBluetoothSettings(){
        try{startActivity(new Intent(Settings.ACTION_BLUETOOTH_SETTINGS));}
        catch(android.content.ActivityNotFoundException absent){notice("Abre los ajustes Bluetooth del dispositivo.");}
    }
    private void chooseBluetooth(boolean child){
        if(opening!=null||connected!=null){
            notice("Cancela o desconecta el enlace actual primero.");return;
        }
        BluetoothLink.State status=bluetoothState();
        if(status==BluetoothLink.State.PERMISSION){
            if(!requestingBluetooth&&BluetoothLink.needsPermission(this)){
                requestingBluetooth=true;
                requestPermissions(new String[]{Manifest.permission.BLUETOOTH_CONNECT},LINK_PERMISSION);
            }else notice("Falta acceso a dispositivos cercanos; revísalo en Ajustes.");
            return;
        }
        if(status!=BluetoothLink.State.READY){diagnoseBluetooth();return;}
        try{
            final List<BluetoothDevice> devices=new ArrayList<>(BluetoothLink.paired(this));
            devices.sort(new Comparator<BluetoothDevice>(){public int compare(BluetoothDevice a,BluetoothDevice b){return a.getAddress().compareTo(b.getAddress());}});
            if(devices.isEmpty()){diagnoseBluetooth();return;}
            String[] labels=new String[devices.size()],addresses=new String[devices.size()];
            for(int i=0;i<labels.length;i++){
                BluetoothDevice device=devices.get(i);String name=device.getName();
                addresses[i]=device.getAddress();
                labels[i]=(name==null?"Dispositivo":name)+" ("+addresses[i]+")";
            }
            new AlertDialog.Builder(this).setTitle(child?"Elige al anfitrión":"Elige al invitado")
                .setItems(labels,new DialogInterface.OnClickListener(){public void onClick(DialogInterface d,int index){
                    String address=addresses[index];
                    beginLink(child,new LinkOpener(){public LinkConnection open(LinkAttempt attempt)throws IOException{
                        if(child)return attempt.own(BluetoothLink.dial(MainActivity.this,address)).connect();
                        try(BluetoothLink.Listener listen=attempt.own(BluetoothLink.listen(MainActivity.this))){
                            return attempt.completed(listen.accept(address,20000));
                        }
                    }});
                }}).setNegativeButton("Cancelar",null).show();
        }catch(IOException|SecurityException unavailable){diagnoseBluetooth();}
    }
    @Override public void onRequestPermissionsResult(int request,String[] names,int[] results){
        super.onRequestPermissionsResult(request,names,results);
        if(request!=LINK_PERMISSION)return;
        requestingBluetooth=false;
        if(results.length>0&&results[0]==PackageManager.PERMISSION_GRANTED)
            notice("Permiso concedido. Vuelve a Enlace y elige el otro teléfono.");
        else notice("Permiso no concedido; no abrí una conexión Bluetooth.");
    }

    // Shared entry point for a later USB/LAN menu. Never invoked without an explicit user selection.
    void beginLink(boolean child,LinkOpener opener){
        if(!foreground||worker==null||opening!=null||connected!=null)return;
        LinkAttempt attempt=new LinkAttempt();opening=attempt;
        linkButton.setText(child?"Conectando…":"Esperando…");
        linkOpen.execute(new Runnable(){public void run(){
            try{
                if(attempt.isCancelled())return;
                LinkConnection link=attempt.completed(opener.open(attempt));
                runOnUiThread(new Runnable(){public void run(){
                    if(opening!=attempt||!foreground||!attempt.take(link)){
                        closeLinkLater(link);return;
                    }
                    opening=null;
                    LinkMailbox mailbox=new LinkMailbox(link);connected=mailbox;
                    worker.submit(new Runnable(){public void run(){
                        if(connected==mailbox&&mailbox.isOpen()){
                            game.attachMultiplayer(child,mailbox);gameLink=mailbox;
                        }
                    }});
                    linkButton.setText("Enlace conectado");
                    notice("Transporte conectado. El juego debe activar el modo multijugador.");
                }});
            }catch(IOException|RuntimeException failed){
                closeLinkQuietly(attempt.cancel());
                runOnUiThread(new Runnable(){public void run(){
                    if(opening==attempt){
                        opening=null;linkButton.setText("Enlace");
                        notice("No se pudo abrir el enlace: "+failed.getMessage());
                    }
                }});
            }
        }});
    }
    void stopLink(){
        LinkAttempt attempt=opening;opening=null;
        if(attempt!=null)closeLinkLater(attempt.cancel());
        LinkMailbox mailbox=connected;connected=null;
        if(mailbox!=null){
            if(worker!=null)worker.submit(new Runnable(){public void run(){
                if(gameLink==mailbox){game.detachMultiplayer();gameLink=null;}
            }});
            closeLinkLater(mailbox);
        }
        if(linkButton!=null)linkButton.setText("Enlace");
    }
    private void closeLinkLater(Closeable value){
        if(value==null)return;
        try{linkClose.execute(new Runnable(){public void run(){closeLinkQuietly(value);}});}
        catch(RejectedExecutionException stopped){
            // A result can reach the Activity after onDestroy. Still never close on UI.
            Thread cleanup=new Thread(new Runnable(){public void run(){closeLinkQuietly(value);}},"gba-link-late-close");
            cleanup.setDaemon(true);cleanup.start();
        }
    }
    private static void closeLinkQuietly(Closeable value){
        if(value==null)return;
        try{value.close();}catch(IOException|RuntimeException failure){android.util.Log.w("GBA2APK","No se pudo cerrar enlace",failure);}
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
        foreground=false;stopLink();
        if(view!=null)view.clear();
        if(ticks!=null)ticks.cancel(false);
        if(worker!=null)worker.submit(new Runnable(){ public void run(){persist();releaseSound();} });
        super.onPause();
    }
    @Override public void onDestroy(){
        foreground=false;stopLink();linkOpen.shutdownNow();linkClose.shutdown();
        if(worker!=null)worker.shutdown();super.onDestroy();
    }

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
