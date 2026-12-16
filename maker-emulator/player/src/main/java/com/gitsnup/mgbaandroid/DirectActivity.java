package com.gitsnup.mgbaandroid;

import android.app.Activity;
import com.gba2apk.coop.CoopProfile;
import com.gba2apk.coop.CoopProfile.VerifiedCoopProfile;
import com.gba2apk.coop.CoopTrust;
import android.app.AlertDialog;
import android.widget.*;
import android.content.SharedPreferences;
import android.content.Intent;
import android.net.Uri;
import android.text.InputFilter;
import java.security.MessageDigest;
import android.graphics.*;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.SystemClock;
import android.util.Log;
import android.hardware.input.InputManager;
import java.util.HashMap;
import static com.gitsnup.mgbaandroid.InputState.*;
import android.view.*;
import android.view.accessibility.*;
import java.io.*;

public final class DirectActivity extends Activity implements InputManager.InputDeviceListener {
    static { System.loadLibrary("main"); }
    static native long nativeOpen(String uri);
    static native int nativeFrame(long player,int keys,int[] argb);
    static native void nativeClose(long player);
    static native int nativeSave(long player,int slot);
    static native int nativeLoad(long player,int slot);
    static native void nativeAudioEnable(long player,boolean enabled);
    static native int nativeAudioTake(long player,short[] pcm);
    static native int nativeCheat(long player,int index,int format,String lines,boolean enabled);
    private static final String TAG="MakerDirectProof";
    private final Object bitmapLock=new Object();
    private final Bitmap game=Bitmap.createBitmap(240,160,Bitmap.Config.ARGB_8888);
    private final int[] pixels=new int[240*160];
    private HandlerThread owner;
    private Handler queue;
    private Display display;
    private volatile boolean active;
    private volatile boolean closed;
    private volatile boolean fresh;
    private final InputState input=new InputState();
    private InputManager inputManager;
    private GamepadBindings gamepad;
    private volatile String status="Abriendo cartucho…";
    // All native calls, including close, execute on one HandlerThread.
    private long core;
    // Build gate: even when enabled, every installation must explicitly opt in.
    private static final boolean LAN_LINK_MENU=true;
    private final DirectLinkOwner cable=new DirectLinkOwner();
    private static final String LAN_LINK_OPT_IN="lan_link_opt_in_v1";
    private DirectLanOptIn lanOptIn;
    private DirectLanPanel lanPanel;
    private ClassicLinkPanel bluetoothPanel;
    private final DirectCableAttempt cableAttempt=new DirectCableAttempt();
    // The LAN invitation controller calls this after authenticating and
    // obtaining confirmation for the exact peer. These hooks do not open
    // sockets or expose a menu. UI-thread entry, core-owner execution.
    private void reportCableAdmission(java.util.function.Consumer<String> result,String failure){
        runOnUiThread(()->{
            if(result!=null)result.accept(failure);
            else if(failure!=null&&active&&!closed)Toast.makeText(this,failure,Toast.LENGTH_SHORT).show();
        });
    }
    private void startAuthenticatedLink(int role,DirectLinkOwner.Channel channel,DirectCableAttempt.Transport transport,
                                        java.util.function.Consumer<String> result){
        if(channel==null)return;
        final Handler scheduler=queue;
        if(scheduler==null || !active || closed || channel.isClosed() || cableAttempt.starting() || cable.running() || coopOwner!=null){
            channel.close();
            if(result!=null)reportCableAdmission(result,"No se pudo iniciar Link. Intenta nuevamente.");
            return;
        }
        final long attempt=cableAttempt.reserve(transport);
        final boolean enableSound=active && showSound && drawn;
        cableAttempt.dispatch(attempt,scheduler::post,()->{
            try {
                if(core==0 || !active || closed || coopOwner!=null || !cableAttempt.current(attempt)){
                    channel.close();
                    if(result!=null)reportCableAdmission(result,"No se pudo iniciar Link. Intenta nuevamente.");
                    return;
                }
                if(!cable.start(core,role,channel,
                        ()->active&&!closed&&coopOwner==null&&cableAttempt.current(attempt),()->{
                    // Rejected Link must not change the solo rate, PCM or
                    // pacer. Enforce 1× only on an admitted core session.
                    activeSpeed=FramePacer.NORMAL;
                    configureAudio(enableSound,FramePacer.NORMAL);
                    clearActiveCheats();
                    queue.removeCallbacks(tick);
                    pacer.reset(SystemClock.uptimeMillis(),FramePacer.NORMAL);
                    queue.post(tick);
                })){
                    if(result!=null||cableAttempt.current(attempt))reportCableAdmission(result,cable.status());
                }else if(result!=null){
                    reportCableAdmission(result,null);
                }
            } finally {
                cableAttempt.complete(attempt);
            }
        },()->{
            channel.close();
            if(result!=null)reportCableAdmission(result,"No se pudo iniciar Link. Intenta nuevamente.");
        });
    }
    void stopLink(){stopLink(null);}
    private void stopLink(DirectCableAttempt.Transport transport){
        if(cableAttempt.revoke(transport)&&queue!=null)queue.post(()->cable.stop());
    }
    private void stopLanLink(){stopLink(DirectCableAttempt.Transport.WIFI);}
    private boolean leaveLinkByUser(DirectCableAttempt.Transport transport){
        final Handler scheduler=queue;
        // Close on the cable owner when it accepts work. If it has already
        // exited, return ownership of the wire close to the exact panel.
        if(scheduler==null||!cableAttempt.depart(transport,scheduler::post,cable::stopByUser))return false;
        Toast.makeText(this,"Saliste de Link. Tu partida local continúa.",Toast.LENGTH_SHORT).show();
        return true;
    }
    private volatile DirectCoopOwner coopOwner;
    private volatile VerifiedCoopProfile coopProfile;
    private DirectCoopPanel coopPanel;
    private static final String CHAT_OPT_IN="coop_chat_opt_in_v1";
    private DirectChatOverlay chatOverlay;
    private volatile boolean chatEnabled;
    private volatile long chatGeneration;
    private volatile long coopLifecycle;
    private long chatSerial;
    private volatile DirectCoopOwner chatOwner;
    private volatile long chatOwnerLifecycle;
    private boolean chatProfileEligible(){return DirectChatEndpoints.profileSupportsChat(coopProfile);}
    private void setChatEnabled(boolean enabled){
        chatEnabled=enabled&&chatProfileEligible();
        getPreferences(MODE_PRIVATE).edit().putBoolean(CHAT_OPT_IN,chatEnabled).apply();
        if(!chatEnabled){chatOwner=null;clearChatPresentation();}
    }
    private void clearChatPresentation(){
        if(chatOverlay!=null)chatOverlay.endScope();
        ++chatGeneration;
    }
    private void refreshChatPresentation(){
        clearChatPresentation();
        if(active&&!closed&&hasWindowFocus()&&chatEnabled&&chatOwner!=null&&chatOwnerLifecycle==coopLifecycle)
            chatOverlay.startScope(chatGeneration);
    }
    private void pollChat(DirectCoopOwner expected){
        if(expected!=chatOwner||chatOwnerLifecycle!=coopLifecycle||!chatEnabled)return;
        String line=DirectChatEndpoints.poll(expected);
        if(line==null)return;
        long generation=chatGeneration, id=++chatSerial;
        runOnUiThread(()->{
            if(active&&!closed&&hasWindowFocus()&&chatEnabled&&chatOwner==expected&&coopOwner==expected&&chatOwnerLifecycle==coopLifecycle
                    &&generation==chatGeneration)chatOverlay.onVerifiedText(generation,id,line);
        });
    }
    private void removeChatOwner(DirectCoopOwner expected){
        if(expected!=null&&chatOwner==expected){
            chatOwner=null;
            runOnUiThread(()->{if(chatOwner==null)clearChatPresentation();});
        }
    }
    private boolean coopMenuEligible(){return coopProfile!=null;}
    private boolean mayUseCoop(){
        return coopMenuEligible()&&lanOptIn!=null&&lanOptIn.permits(active&&!closed&&!isFinishing()&&!isDestroyed());
    }
    private VerifiedCoopProfile exactCoopProfile(byte[] rom,long size){
        if(!DirectCoopNative.built())return null;
        String asset=CoopProfile.ASSET.substring("assets/".length());
        try(InputStream in=getAssets().open(asset)){
            java.io.ByteArrayOutputStream raw=new java.io.ByteArrayOutputStream();
            byte[] buffer=new byte[128];
            for(int n;(n=in.read(buffer))!=-1;){
                if(n>CoopProfile.MAX_PROFILE_BYTES-raw.size())return null;
                raw.write(buffer,0,n);
            }
            VerifiedCoopProfile profile=CoopTrust.verifier().parseVerified(raw.toByteArray(),rom,size);
            return profile!=null&&(profile.abi()==4||DirectChatEndpoints.profileSupportsChat(profile))&&profile.romSize()==16*1024*1024?profile:null;
        }catch(java.io.IOException|RuntimeException bad){return null;}
    }
    private void showCoopMenu(){
        if(!coopMenuEligible()||lanOptIn==null||!active||closed)return;
        if(!lanOptIn.isEnabled()){
            new AlertDialog.Builder(this).setTitle("Co‑op")
                .setMessage("Activa Link por Wi‑Fi para emparejar con el mismo parche. Solo si ambos aceptan jugar dentro del juego se comparten nombre, apariencia y ubicación. No se comparten partidas.")
                .setNegativeButton("Volver",null).setPositiveButton("Activar Link",(d,w)->{
                    if(!active||closed||isFinishing()||isDestroyed())return;
                    lanOptIn.setEnabled(true);
                    getPreferences(MODE_PRIVATE).edit().putBoolean(LAN_LINK_OPT_IN,true).apply();
                    showCoopMenu();
                }).show();
            return;
        }
        if(!mayUseCoop())return;
        if(coopPanel==null)coopPanel=new DirectCoopPanel(this,new DirectCoopPanel.Peer(){
            @Override public void paired(DirectCoopSession admission){attachCoop(admission);}
            @Override public void stopped(){ /* transport closes; normal core frame retires it */ }
            @Override public Runnable pendingWithdrawal(){
                DirectCoopOwner expected=coopOwner;
                final int ticket=expected==null?0:expected.pendingWithdrawalTicket();
                if(ticket==0)return null;
                return ()->queue.post(()->{
                    if(!active||closed||coopOwner!=expected||!expected.withdraw(ticket,SystemClock.elapsedRealtime()))
                        coopNotice("Esa invitación ya no está pendiente.");
                });
            }
        },this::mayUseCoop,()->{
            if(coopPanel!=null){coopPanel.destroy();coopPanel=null;}
            disableLanLink();
        },coopProfile,this::chatProfileEligible,()->chatEnabled,this::setChatEnabled);
        coopPanel.showMenu();
    }
    boolean linkControlsLocked(){return cableAttempt.starting() || cable.running() || coopOwner!=null;}
    /** Called only for this Activity’s authenticated, profile-bound co-op panel. */
    private void attachCoop(DirectCoopSession admitted){
        final VerifiedCoopProfile profile=coopProfile;
        final long lifecycle=coopLifecycle;
        queue.post(()->{
            if(lifecycle!=coopLifecycle||profile==null||profile!=coopProfile||core==0||closed||!active||!drawn||linkControlsLocked()
                ||activeSpeed!=FramePacer.NORMAL){admitted.close();coopNotice("Vuelve al mapa y desactiva el avance rápido antes de conectar.");return;}
            DirectCoopOwner owner=new DirectCoopOwner(DirectCoopOwner.nativeCore(core,profile),admitted,this::coopNotice);
            if(owner.startAndBind(admitted::start)){
                if(lifecycle!=coopLifecycle||!active||closed){owner.retire(false);return;}
                coopOwner=owner;
                if(chatEnabled&&chatProfileEligible()&&DirectChatEndpoints.negotiated(admitted)){
                    chatOwnerLifecycle=lifecycle;chatOwner=owner;chatSerial=0;
                    runOnUiThread(()->{if(coopOwner==owner&&chatOwner==owner)refreshChatPresentation();});
                }
                coopNotice("Link conectado. Abre Start > Coop para invitar; estar conectados no comparte datos del juego.");}
            else {coopNotice("No se pudo vincular el mapa. Abre el juego sin cargar un estado rápido e inténtalo desde el mapa.");}
        });
    }
    private void coopNotice(String message){
        runOnUiThread(()->{if(active&&!closed&&!isDestroyed())Toast.makeText(this,message,Toast.LENGTH_LONG).show();});
    }
    private void stopCoop(){
        DirectCoopOwner old=coopOwner;
        if(old!=null){removeChatOwner(old);old.retire(true);coopOwner=null;}
    }
    String linkStatus(){return cable.status();}
    private SlotPreviewStore slots;
    private final FramePacer pacer=new FramePacer();
    private static final int[] SPEEDS={4,6,8,10};
    private static final String[] SPEED_LABELS={"2×","3×","4×","5×"};
    private static final int DEFAULT_FAST=4;
    private volatile int activeSpeed=FramePacer.NORMAL;
    private int preferredSpeed=DEFAULT_FAST;
    private final DirectAutoSaveSchedule autoSave=new DirectAutoSaveSchedule();
    private static final String RESUME_ON_OPEN="resume-on-open";
    private boolean resumeOnOpen;
    private DirectAudio audio;
    private final DirectBatteryExport battery=new DirectBatteryExport(this);
    private final DirectRumble rumble=new DirectRumble();
    private DirectMotion motion;
    private final short[] pcm=new short[DirectAudio.MAX_FRAMES*DirectAudio.CHANNELS];
    private boolean showSound=true;
    private boolean audioCapture;
    private boolean drawn;
    private void setSoundActive(boolean requested){
        final boolean enable=requested && showSound && drawn;
        // Read the rate on the owner so a sound toggle queued during Link
        // admission cannot restore a stale solo speed to the converter.
        queue.post(()->configureAudio(enable,activeSpeed));
    }
    // The pacer, converter, and mGBA PCM capture change together on the core owner.
    private void configureAudio(boolean enabled,int rate){
        if(closed)return;
        audio.configure(enabled,rate);
        audioCapture=enabled;
        if(core!=0)nativeAudioEnable(core,enabled);
    }
    private void applySpeed(int rate){
        if(linkControlsLocked()){
            Toast.makeText(this,"Enlace: velocidad fija en 1×",Toast.LENGTH_SHORT).show();
            return;
        }
        if(activeSpeed==rate)return;
        activeSpeed=rate;
        final boolean enable=active && showSound && drawn;
        queue.post(()->{
            configureAudio(enable,rate);
            pacer.reset(SystemClock.uptimeMillis(),rate);
        });
        if(display!=null)display.invalidate();
        Toast.makeText(this,"Velocidad "+(rate/2)+"×",Toast.LENGTH_SHORT).show();
    }
    private void toggleSpeed(){
        applySpeed(activeSpeed==FramePacer.NORMAL?preferredSpeed:FramePacer.NORMAL);
    }
    private void selectSpeed(){
        if(linkControlsLocked()){
            Toast.makeText(this,"Enlace: velocidad fija en 1×",Toast.LENGTH_SHORT).show();
            return;
        }
        input.cancelTouch();
        new AlertDialog.Builder(this).setTitle("Avance rápido")
            .setSingleChoiceItems(SPEED_LABELS,java.util.Arrays.binarySearch(SPEEDS,preferredSpeed),(dialog,which)->{
                preferredSpeed=SPEEDS[which];
                getPreferences(MODE_PRIVATE).edit().putInt("preferred_speed",preferredSpeed).apply();
                if(activeSpeed!=FramePacer.NORMAL)applySpeed(preferredSpeed);
                dialog.dismiss();
            }).setNegativeButton("Volver",null).show();
    }
    private final RectF saveMenuHit=new RectF();
    private boolean reported;
    private final Runnable tick=new Runnable(){
        @Override public void run(){
            if(!active || closed || core==0)return;
            motion.ownerFrame(core);
            final int keys=input.frame();
            final boolean linking=cable.running();
            final long linkTicket=linking?cableAttempt.ticket():0;
            int frame=cable.render(core,keys,pixels,SystemClock.uptimeMillis());
            if(frame==DirectLinkOwner.PENDING){
                // A slice is not a displayed frame; no clock/audio/save step.
                queue.postDelayed(this,1);
                return;
            }
            if(linking && !cable.running()){
                pacer.reset(SystemClock.uptimeMillis(),FramePacer.NORMAL);
                final String disconnected=cable.status();
                runOnUiThread(()->{
                    if(active&&!closed)cableAttempt.reportIfCurrent(linkTicket,disconnected,
                            why->Toast.makeText(DirectActivity.this,why,Toast.LENGTH_SHORT).show());
                });
            }
            if(frame==DirectLinkOwner.SOLO)frame=nativeFrame(core,keys,pixels);
            if(frame<0){stopCoop();active=false; motion.running(false);motion.ownerFrame(core); rumble.running(false);rumble.ownerFrame(core); status="Falló la ejecución del cuadro";display.postInvalidate();return;}
            DirectCoopOwner mod=coopOwner;
            if(mod!=null){
                mod.pulse(SystemClock.elapsedRealtime());
                if(mod.retired()){removeChatOwner(mod);coopOwner=null;}
                else pollChat(mod);
            }
            rumble.ownerFrame(core);
            synchronized(bitmapLock){game.setPixels(pixels,0,240,0,0,240,160);fresh=true;}
            if(!reported){reported=true;Log.i(TAG,"Decoded first mGBA frame "+frame);}
            if(autoSave.shouldSave(SystemClock.uptimeMillis(),linkControlsLocked()))nativeSave(core,0);
            display.postInvalidate();
            if(audioCapture){int n=nativeAudioTake(core,pcm);if(n>0)audio.offer(pcm,n);}
            queue.postAtTime(this,pacer.advance(SystemClock.uptimeMillis()));
        }
    };
    @Override public void onCreate(Bundle state){
        super.onCreate(state);
        getWindow().getDecorView().setSystemUiVisibility(5894);
        resumeOnOpen=getPreferences(MODE_PRIVATE).getBoolean(RESUME_ON_OPEN,true);
        final boolean restoreAtStartup=resumeOnOpen;
        int savedSpeed=getPreferences(MODE_PRIVATE).getInt("preferred_speed",DEFAULT_FAST);
        if(java.util.Arrays.binarySearch(SPEEDS,savedSpeed)>=0)preferredSpeed=savedSpeed;
        inputManager=(InputManager)getSystemService(INPUT_SERVICE);
        gamepad=new GamepadBindings(this,inputManager);
        owner=new HandlerThread("DirectCoreOwner");
        owner.start();
        queue=new Handler(owner.getLooper());
        audio=new DirectAudio();
        if(LAN_LINK_MENU||DirectCoopNative.built())lanOptIn=new DirectLanOptIn(getPreferences(MODE_PRIVATE).getBoolean(LAN_LINK_OPT_IN,false));
        motion=new DirectMotion(this);
        display=new Display();
        chatEnabled=getPreferences(MODE_PRIVATE).getBoolean(CHAT_OPT_IN,false);
        chatOverlay=new DirectChatOverlay(this);
        FrameLayout scene=new FrameLayout(this);
        scene.addView(display,new FrameLayout.LayoutParams(-1,-1));
        scene.addView(chatOverlay,new FrameLayout.LayoutParams(-1,-1));
        setContentView(scene);
        queue.post(()->{
            try{
                File cart=new File(getFilesDir(),"cartridge.gba");
                File staging=new File(getFilesDir(),"cartridge.new");
                MessageDigest romHash=MessageDigest.getInstance("SHA-256");
                MessageDigest retroHash=MessageDigest.getInstance("SHA-1");
                java.util.zip.CRC32 retroCrc=new java.util.zip.CRC32();
                try(InputStream src=getAssets().open("game.gba"); FileOutputStream out=new FileOutputStream(staging)){
                    byte[] b=new byte[32768];
                    long size=0;
                    for(int n;(n=src.read(b))!=-1;){
                        size+=n;
                        if(size>32L*1024*1024)throw new IOException("oversized");
                        romHash.update(b,0,n);retroHash.update(b,0,n);retroCrc.update(b,0,n);
                        out.write(b,0,n);
                    }
                    out.getFD().sync();
                }
                if(!staging.renameTo(cart))throw new IOException("rename");
                core=nativeOpen(cart.getAbsolutePath());
                if(core==0)throw new IOException("native load");
                // Only once per core open, before any frame. onResume() only unpauses.
                int restored=StartupResume.restore(cart,restoreAtStartup,
                    ()->closed||linkControlsLocked(),slot->nativeLoad(core,slot)==0);
                if(restored!=StartupResume.NONE)runOnUiThread(()->{
                    if(active&&!isFinishing()&&!isDestroyed())Toast.makeText(this,
                        restored==StartupResume.QUICK?"Guardado rápido reanudado":"Autoguardado reanudado",
                        Toast.LENGTH_SHORT).show();
                });
                StringBuilder key=new StringBuilder("cheats-");
                byte[] romFingerprint=romHash.digest();
                coopProfile=exactCoopProfile(romFingerprint,cart.length());
                slots=new SlotPreviewStore(getFilesDir(),romFingerprint);
                for(byte b:romFingerprint)key.append(Character.forDigit((b>>4)&15,16)).append(Character.forDigit(b&15,16));
                final SharedPreferences prefs=getSharedPreferences(key.toString(),MODE_PRIVATE);
                CheatIndex.Cart header=CheatIndex.Cart.read(cart,key.substring("cheats-".length()));
                StringBuilder retroSha1=new StringBuilder();
                for(byte b:retroHash.digest())retroSha1.append(Character.forDigit((b>>4)&15,16)).append(Character.forDigit(b&15,16));
                final CheatIndex.Cart detected=header==null?null:new CheatIndex.Cart(header.code,header.rev,header.size,header.sha,
                    retroSha1.toString().toUpperCase(java.util.Locale.ROOT),retroCrc.getValue());
                final String identity=CheatCatalog.identity(detected);
                StoredCheats library=null;
                try{library=loadSavedCheats(prefs);}catch(IOException ignored){/* Preserve unreadable on-disk data. */}
                final StoredCheats installedLibrary=library;
                runOnUiThread(()->{cheatPrefs=prefs;savedCheats=installedLibrary;cheatIdentity=identity;cheatCart=detected;});
                if(active && !closed){
                    queue.removeCallbacks(tick);
                    pacer.reset(SystemClock.uptimeMillis(),activeSpeed);
                    queue.post(tick);
                }
            }catch(Exception failure){
                Log.e(TAG,"Direct player could not stage/load cartridge",failure);
                status="No se pudo cargar el cartucho";
                display.postInvalidate();
            }
        });
    }
    @Override public void onResume(){
        super.onResume();
        active=true;
        if(inputManager!=null)inputManager.registerInputDeviceListener(this,new Handler(getMainLooper()));
        if(gamepad!=null)gamepad.resume();
        if(bluetoothPanel!=null)bluetoothPanel.resume();
        rumble.focused(hasWindowFocus());
        rumble.running(true);
        motion.running(true);
        if(drawn)setSoundActive(true);
        queue.post(()->{
            queue.removeCallbacks(tick);
            if(core!=0&&!closed){pacer.reset(SystemClock.uptimeMillis(),activeSpeed); queue.post(tick);}
        });
    }
    @Override public void onPause(){
        ++coopLifecycle;
        chatOwner=null; // Reject pending callbacks synchronously, before asking the core owner to retire.
        clearChatPresentation();
        if(display!=null)display.cancelSpeed();
        rumble.running(false);
        motion.running(false);
        queue.post(()->{stopCoop();rumble.ownerFrame(core);motion.ownerFrame(core);});
        setSoundActive(false);
        active=false; input.clearAt(SystemClock.uptimeMillis()); queue.removeCallbacks(tick);
        if(inputManager!=null)inputManager.unregisterInputDeviceListener(this);
        if(gamepad!=null)gamepad.pause();
        if(lanPanel!=null)lanPanel.stop();
        if(bluetoothPanel!=null&&!bluetoothPanel.mayPauseForCopy()){bluetoothPanel.pause();}
        if(coopPanel!=null)coopPanel.stop();
        stopLink();
        super.onPause();
    }
    @Override public void onDestroy(){
        ++coopLifecycle;
        chatOwner=null;
        clearChatPresentation();
        battery.close();
        if(lanPanel!=null)lanPanel.destroy();
        if(bluetoothPanel!=null){bluetoothPanel.destroy();bluetoothPanel=null;}
        if(coopPanel!=null)coopPanel.destroy();
        rumble.close();
        motion.running(false);
        audio.close();
        closed=true;active=false;input.clearAt(SystemClock.uptimeMillis());
        if(inputManager!=null)inputManager.unregisterInputDeviceListener(this);
        queue.post(()->{stopCoop();cable.stop();if(core!=0)nativeClose(core);core=0;owner.quitSafely();});
        super.onDestroy();
    }
    @Override public void onWindowFocusChanged(boolean focused){
        super.onWindowFocusChanged(focused);
        rumble.focused(focused);
        if(focused && bluetoothPanel!=null)bluetoothPanel.resume();
        if(focused)refreshChatPresentation();else clearChatPresentation();
        input.clearAt(SystemClock.uptimeMillis());
        if(!focused){if(display!=null){display.cancelSpeed();display.clearStick();display.invalidate();}}
    }
    @Override public void onInputDeviceAdded(int id){
        // An input event may have already recognized this exact pad.
        if(active&&gamepad!=null)gamepad.refresh(-1);
    }
    @Override public void onInputDeviceChanged(int id){onInputDeviceRemoved(id);}
    @Override public void onInputDeviceRemoved(int id){
        if(!active)return;
        rumble.deviceChanged(id);input.disconnect(id,SystemClock.uptimeMillis());
        if(gamepad!=null)gamepad.refresh(id);
        if(display!=null)display.invalidate();
    }
    static int androidKey(int key){
        switch(key){
            case KeyEvent.KEYCODE_BUTTON_A: case KeyEvent.KEYCODE_BUTTON_X: case KeyEvent.KEYCODE_X: return A;
            case KeyEvent.KEYCODE_BUTTON_B: case KeyEvent.KEYCODE_BUTTON_Y: case KeyEvent.KEYCODE_Z: return B;
            case KeyEvent.KEYCODE_BUTTON_START: case KeyEvent.KEYCODE_ENTER: case KeyEvent.KEYCODE_NUMPAD_ENTER: return START;
            case KeyEvent.KEYCODE_BUTTON_SELECT: case KeyEvent.KEYCODE_DEL: case KeyEvent.KEYCODE_SHIFT_RIGHT: return SELECT;
            case KeyEvent.KEYCODE_DPAD_RIGHT: return RIGHT;
            case KeyEvent.KEYCODE_DPAD_LEFT: return LEFT;
            case KeyEvent.KEYCODE_DPAD_UP: return UP;
            case KeyEvent.KEYCODE_DPAD_DOWN: return DOWN;
            case KeyEvent.KEYCODE_BUTTON_L2: case KeyEvent.KEYCODE_BUTTON_L1: case KeyEvent.KEYCODE_A: return L;
            case KeyEvent.KEYCODE_BUTTON_R2: case KeyEvent.KEYCODE_BUTTON_R1: case KeyEvent.KEYCODE_S: return R;
            default: return 0;
        }
    }
    @Override public boolean dispatchKeyEvent(KeyEvent e){
        int action=e.getAction();
        if((action!=KeyEvent.ACTION_DOWN&&action!=KeyEvent.ACTION_UP)||!active||!hasWindowFocus())
            return super.dispatchKeyEvent(e);
        if((action==KeyEvent.ACTION_UP||e.isCanceled())&&
                input.consumeOwnedRelease(e.getDeviceId(),e.getKeyCode(),e.getDownTime(),e.isCanceled())){
            if(display!=null)display.invalidate();
            return true;
        }
        boolean down=action==KeyEvent.ACTION_DOWN;
        boolean hid=e.isFromSource(InputDevice.SOURCE_GAMEPAD)||e.isFromSource(InputDevice.SOURCE_JOYSTICK)
            ||GamepadBindings.eligible(e);
        if(down&&(!hid||e.isCanceled())&&
                input.consumeHeldHidFallbackDown(e.getDeviceId(),e.getKeyCode(),e.getDownTime(),e.getRepeatCount(),e.isCanceled())){
            if(display!=null)display.invalidate();
            return true;
        }
        int fallback=androidKey(e.getKeyCode());
        int bit=gamepad==null?fallback:gamepad.button(e,fallback);
        if(bit==0)return super.dispatchKeyEvent(e);
        if(hid){
            boolean accepted=input.hidKey(e.getDeviceId(),e.getKeyCode(),e.getDownTime(),down,
                    e.getRepeatCount(),e.isCanceled(),bit,GamepadBindings.keyDeviceEnabled(e.getDevice()));
            if(accepted&&down&&!e.isCanceled()&&gamepad!=null)gamepad.used(e.getDevice());
        }else input.fallbackKey(e.getDeviceId(),e.getKeyCode(),e.getDownTime(),
                down?bit:0,e.getRepeatCount(),e.isCanceled());
        if(display!=null)display.invalidate();
        return true;
    }
    private static final int[] PAD_AXES={
        MotionEvent.AXIS_X,MotionEvent.AXIS_Y,MotionEvent.AXIS_HAT_X,MotionEvent.AXIS_HAT_Y,
        MotionEvent.AXIS_LTRIGGER,MotionEvent.AXIS_RTRIGGER
    };
    @Override public boolean dispatchGenericMotionEvent(MotionEvent e){
        if(!active||!hasWindowFocus()||!GamepadBindings.controllerMotion(e))
            return super.dispatchGenericMotionEvent(e);
        if(e.getActionMasked()==MotionEvent.ACTION_CANCEL){
            input.cancelMotion(e.getDeviceId(),e.getEventTime());
            if(display!=null)display.invalidate();
            return true;
        }
        if(e.getActionMasked()==MotionEvent.ACTION_MOVE){
            InputDevice d=e.getDevice();
            InputDevice.MotionRange[] ranges=new InputDevice.MotionRange[PAD_AXES.length];
            if(d!=null)for(int i=0;i<PAD_AXES.length;i++){
                ranges[i]=i<4?GamepadBindings.motionRange(d,PAD_AXES[i],e.getSource())
                    :GamepadBindings.triggerRange(d,e.getSource(),i==4);
            }
            int channels=0;
            for(int i=0;i<ranges.length;i++){
                InputDevice.MotionRange range=ranges[i];
                // An unusable directional range is absent, not a centered stick/hat.
                if(range!=null&&(i>=4||GamepadProfile.directionalRangeUsable(
                    range.getMin(),range.getMax(),range.getFlat())))channels|=1<<i;
            }
            int leftTarget=gamepad==null?L:gamepad.mapped(d,KeyEvent.KEYCODE_BUTTON_L2,L);
            int rightTarget=gamepad==null?R:gamepad.mapped(d,KeyEvent.KEYCODE_BUTTON_R2,R);
            int history=e.getHistorySize();
            boolean moved=input.motionBatch(e.getDeviceId(),history+1,
                sample->sample<history?e.getHistoricalEventTime(sample):e.getEventTime(),(sample,channel)->{
                InputDevice.MotionRange range=ranges[channel];
                if(range==null)return 0;
                int axis=range.getAxis();
                float value=sample<history?e.getHistoricalAxisValue(axis,sample):e.getAxisValue(axis);
                if(!Float.isFinite(value))return Float.NaN;
                return channel<4?GamepadProfile.axis(value,range.getMin(),range.getMax(),range.getFlat())
                    :GamepadProfile.trigger(value,range.getMin(),range.getMax(),range.getFlat());
            },channels,leftTarget,rightTarget);
            if(moved&&gamepad!=null)gamepad.used(d);
            if(display!=null)display.invalidate();
            return true;
        }
        return super.dispatchGenericMotionEvent(e);
    }

    private static final String[] CHEAT_FORMATS={"CodeBreaker","GameShark v1/v2","GameShark v1/v2 (raw)",
        "Action Replay v3","Action Replay v3 (raw)","VBA (dirección:valor)"};
    private SharedPreferences cheatPrefs;
    private boolean cheatBatchBusy,cheatCatalogBusy;
    private String cheatIdentity="";
    private CheatIndex.Cart cheatCart;
    private static final int PICK_CHEATS=7235;
    private static final String SAVED_CHEATS_KEY="saved-library-v1";
    private static final int ACTIVE_CHEAT_LIMIT=16;
    private StoredCheats savedCheats;
    private final long[] ownerActiveCheats=new long[ACTIVE_CHEAT_LIMIT];
    private volatile long[] activeCheats=new long[ACTIVE_CHEAT_LIMIT];

    private static StoredCheats loadSavedCheats(SharedPreferences prefs)throws IOException{
        if(prefs.contains(SAVED_CHEATS_KEY))return StoredCheats.decode(prefs.getString(SAVED_CHEATS_KEY,""));
        StoredCheats library=new StoredCheats();
        for(int i=0;i<16;i++){
            String name=prefs.getString("name"+i,"");
            int format=prefs.getInt("format"+i,-1);
            String code=prefs.getString("code"+i,"");
            if(name.isEmpty()||format<0||format>5)continue;
            String normalized=CheatInput.normalize(format,code);
            if(normalized!=null)library.add(format,name,normalized,prefs.getString("source"+i,""));
        }
        // Keep the legacy keys intact for rollback; the new key is authoritative once present.
        if(!library.entries().isEmpty())persistSavedCheats(prefs,library);
        return library;
    }
    private static void persistSavedCheats(SharedPreferences prefs,StoredCheats library)throws IOException{
        if(!prefs.edit().putString(SAVED_CHEATS_KEY,library.encode()).commit())
            throw new IOException("No se pudo escribir la biblioteca");
    }
    private void clearActiveCheats(){
        java.util.Arrays.fill(ownerActiveCheats,0L);
        activeCheats=ownerActiveCheats.clone();
    }
    private static int activeSlot(long[] slots,long id){
        if(id<=0)return -1;
        for(int i=0;i<slots.length;i++)if(slots[i]==id)return i;
        return -1;
    }
    private void stopActiveCheat(long id){
        if(LiveCheatSlots.change(ownerActiveCheats,id,false,
            (slot,enable)->nativeCheat(core,slot,0,null,enable))==0)
            activeCheats=ownerActiveCheats.clone();
    }
    private String savedCheatQuery="";
    private boolean savedCheatFilterOpen;
    private void showCheats(){
        if(cheatBatchBusy){cheatMessage("Hay una importación de trucos en curso");return;}
        if(linkControlsLocked()){cheatMessage("Los trucos no están disponibles durante Link");return;}
        if(cheatPrefs==null){cheatMessage("Todavía se está abriendo el juego");return;}
        CheatSheet sheet=new CheatSheet(this,"Trucos",this::showSaveMenu);
        if(savedCheats==null){cheatMessage("No pude leer la biblioteca de trucos. No se sobrescribió el archivo.");return;}
        final java.util.List<StoredCheats.Entry> entries=savedCheats.entries();
        LinearLayout actions=new LinearLayout(this);
        sheet.options.addView(actions,new LinearLayout.LayoutParams(-1,-2));
        sheet.appendAction(actions,sheet.button("Buscar",()->{sheet.dialog.dismiss();chooseCheatProvider();}));
        sheet.appendAction(actions,sheet.button("Importar",()->{sheet.dialog.dismiss();showCheatImportOptions();}));
        Button add=sheet.button("Añadir",()->{sheet.dialog.dismiss();editCheat(0);});
        add.setContentDescription("Añadir un código manualmente");
        sheet.appendAction(actions,add);
        if(hasCheatResultDraft())sheet.appendAction(actions,sheet.button("Resultados",()->{
            sheet.dialog.dismiss();reopenCheatResults();
        }));
        CheatSheet.SavedRows adapter=new CheatSheet.SavedRows(sheet);
        sheet.list.setItemsCanFocus(true);
        sheet.list.setAdapter(adapter);
        final TextView feedback=sheet.text("",13,CheatSheet.ACCENT);
        feedback.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        feedback.setVisibility(View.GONE);
        sheet.options.addView(feedback,new LinearLayout.LayoutParams(-1,-2));
        java.util.function.Consumer<String> explain=text->{
            if(!sheet.dialog.isShowing()){if(!text.isEmpty())cheatMessage(text);return;}
            feedback.setText(text);
            feedback.setVisibility(text.isEmpty()?View.GONE:View.VISIBLE);
        };
        final EditText query=new EditText(this);
        query.setSingleLine(true);query.setTextSize(14);query.setMinHeight(sheet.dp(48));
        query.setTextColor(CheatSheet.TEXT);query.setHintTextColor(CheatSheet.SECONDARY);
        query.setHint("Nombre, origen o estado del truco");
        query.setFilters(new InputFilter[]{new InputFilter.LengthFilter(120)});
        query.setImeOptions(android.view.inputmethod.EditorInfo.IME_FLAG_NO_EXTRACT_UI |
            android.view.inputmethod.EditorInfo.IME_ACTION_DONE);
        query.setText(savedCheatQuery);
        LinearLayout filters=new LinearLayout(this);filters.setGravity(Gravity.CENTER_VERTICAL);
        filters.setVisibility(!entries.isEmpty()&&savedCheatFilterOpen?View.VISIBLE:View.GONE);
        filters.addView(query,new LinearLayout.LayoutParams(0,-2,1));
        sheet.options.addView(filters,new LinearLayout.LayoutParams(-1,-2));
        if(!entries.isEmpty()){
            Button filter=sheet.button(savedCheatFilterOpen?"Ocultar filtro":"Filtrar",()->{});
            filter.setOnClickListener(v->{
                savedCheatFilterOpen=!savedCheatFilterOpen;
                if(!savedCheatFilterOpen){finishCheatTyping(sheet,query);query.setText("");}
                filters.setVisibility(savedCheatFilterOpen?View.VISIBLE:View.GONE);
                filter.setText(savedCheatFilterOpen?"Ocultar filtro":"Filtrar");
            });
            sheet.headerAction(filter);
        }
        query.setOnEditorActionListener((v,action,event)->{
            if(action!=android.view.inputmethod.EditorInfo.IME_ACTION_DONE)return false;
            finishCheatTyping(sheet,query);return true;
        });
        Runnable refresh=()->{
            savedCheatQuery=query.getText().toString();
            long[] running=activeCheats;
            java.util.ArrayList<CheatSheet.SavedRow> rows=new java.util.ArrayList<>();
            for(StoredCheats.Entry e:entries){
                boolean checked=activeSlot(running,e.id)>=0;
                String state=checked?"Activo":"Apagado";
                String source=e.source.isEmpty()?"Local":e.source;
                if(!CheatBatch.matchesText(e.name+" "+source+" "+state,savedCheatQuery))continue;
                rows.add(new CheatSheet.SavedRow(e.id,e.name,state+" · "+source,checked));
            }
            sheet.empty.setText(entries.isEmpty()?"Aún no hay trucos guardados.":"No hay trucos guardados con ese filtro.");
            adapter.set(rows);
        };
        watchCheatQuery(query,refresh);
        adapter.toggle=(id,enabled)->{
            StoredCheats.Entry entry=savedCheats==null?null:savedCheats.get(id);
            if(entry==null){explain.accept("El truco ya no está guardado.");return;}
            toggleSavedCheat(entry,enabled,explain,refresh);
        };
        adapter.edit=id->{
            if(cheatBatchBusy){explain.accept("Espera a que termine el cambio.");return;}
            if(linkControlsLocked()){explain.accept("Los trucos no están disponibles durante Link.");return;}
            sheet.dialog.dismiss();editCheat(id);
        };
        sheet.adjustForInput(filters,actions,query,()->finishCheatTyping(sheet,query));
        refresh.run();sheet.show();
    }
    private void showCheatImportOptions(){
        new AlertDialog.Builder(this).setTitle("Importar trucos")
            .setItems(new String[]{"Archivo RetroArch o mGBA","Catálogo local (.tsv)"},(d,i)->{
                if(i==0)beginCheatImport();else pickCheatFile(PICK_CHEATS+CHEAT_FORMATS.length);
            }).setNegativeButton("Volver",(d,w)->showCheats()).setOnCancelListener(d->showCheats()).show();
    }
    private void chooseCheatProvider(){
        final java.util.List<CheatProviders.Provider> providers=CheatProviders.ALL;
        String[] labels=new String[providers.size()+1];
        for(int i=0;i<providers.size();i++){
            CheatProviders.Provider p=providers.get(i);
            labels[i]=p.label+(p.enabled()?"":" · todavía no disponible");
        }
        labels[providers.size()]="Consultar el índice de ediciones";
        new AlertDialog.Builder(this).setTitle("Buscar trucos")
            .setItems(labels,(d,i)->{
                if(i==providers.size())browseCheatIndex();else offerOnlineCheatCatalog(providers.get(i));
            }).setNegativeButton("Volver",(d,w)->showCheats()).setOnCancelListener(d->showCheats()).show();
    }
    private static final class CheatResults {
        final CheatSelectionSession draft;
        final CheatProviders.Provider provider;
        final CheatIndex.Cart cart;
        String title,reasons,catalogEmpty,catalogStamp="",revision;
        int unsupportedFormat;
        boolean cached,refreshing,refreshFailed;
        long checkedAtMillis;
        CheatResults pending;
        Runnable onRefresh;
        void changed(){if(onRefresh!=null)onRefresh.run();}
        static boolean sameRows(CheatResults a,CheatResults b){
            return CheatBatch.sameCatalogContent(a.title,a.reasons,a.catalogEmpty,a.unsupportedFormat,a.draft.entries,
                b.title,b.reasons,b.catalogEmpty,b.unsupportedFormat,b.draft.entries);
        }
        void confirmedUnchanged(CheatResults next){
            checkedAtMillis=next.checkedAtMillis;catalogStamp=next.catalogStamp;revision=next.revision;
            cached=false;pending=null;
        }
        int adopt(CheatResults next){
            int withdrawn=draft.replace(next.draft.entries);
            title=next.title;reasons=next.reasons;catalogStamp=next.catalogStamp;revision=next.revision;checkedAtMillis=next.checkedAtMillis;
            cached=next.cached;catalogEmpty=next.catalogEmpty;unsupportedFormat=next.unsupportedFormat;
            pending=null;refreshFailed=false;
            return withdrawn;
        }
        CheatResults(java.util.List<CheatCatalog.Entry> rows,String title,String reasons,
                CheatProviders.Provider provider,CheatIndex.Cart cart){
            draft=new CheatSelectionSession(rows);this.title=title;this.reasons=reasons;
            this.provider=provider;this.cart=cart;
        }
    }
    private CheatResults lastCheatResults;
    private final java.util.Map<String,CheatResults> cheatDrafts=new java.util.HashMap<>();
    private void offerOnlineCheatCatalog(CheatProviders.Provider provider){
        if(!provider.enabled()){
            new AlertDialog.Builder(this).setTitle(provider.label)
                .setMessage(provider.disabledReason).setNegativeButton("Volver",(d,w)->chooseCheatProvider())
                .setOnCancelListener(d->chooseCheatProvider()).show();
            return;
        }
        if(cheatCatalogBusy){cheatMessage("Ya se está consultando el catálogo");return;}
        if(linkControlsLocked()||cheatBatchBusy||cheatPrefs==null)return;
        final CheatIndex.Cart cart=cheatCart;
        if(cart==null){cheatMessage("Todavía no pude identificar esta ROM");return;}
        CheatResults saved=cheatDrafts.get(provider.id);
        if(saved!=null&&saved.cart==cart){showCheatChoices(saved);return;}
        if(provider==CheatProviders.LIBRETRO)
            fetchOnlineCheats(provider,cart,CheatProviders.CacheAccess.OFFLINE,null);
        else consentCheatLookup(provider,cart,false,null);
    }
    private void consentCheatLookup(CheatProviders.Provider provider,CheatIndex.Cart cart,
            boolean refresh,CheatResults previous){
        Runnable back=previous==null?this::chooseCheatProvider:()->{};
        new AlertDialog.Builder(this).setTitle(refresh?"¿Actualizar desde "+provider.label+"?":
                "¿Buscar trucos en "+provider.label+"?")
            .setMessage(provider.consent)
            .setPositiveButton(refresh?"Actualizar":"Buscar",(d,w)->fetchOnlineCheats(provider,cart,CheatProviders.CacheAccess.CONSENTED_REFRESH,previous))
            .setNegativeButton("Cancelar",(d,w)->back.run()).setOnCancelListener(d->back.run()).show();
    }
    private void fetchOnlineCheats(CheatProviders.Provider provider,CheatIndex.Cart cart,
            CheatProviders.CacheAccess access,CheatResults previous){
        final boolean offline=access==CheatProviders.CacheAccess.OFFLINE;
        if(cheatCatalogBusy||linkControlsLocked()||cheatBatchBusy||cart!=cheatCart)return;
        cheatCatalogBusy=true;
        if(previous!=null){previous.refreshing=true;previous.refreshFailed=false;previous.changed();}
        if(!offline&&previous==null)cheatMessage("Buscando en "+provider.label+"…");
        final File cache=new File(getFilesDir(),"libretro-catalog-v1");
        new Thread(()->{
            CheatProviders.Result answer=null;
            try{
                if(provider==CheatProviders.LIBRETRO)answer=CheatProviders.libretroCatalog(cache,cart,access);
                else if(!offline)answer=provider.find(cart);
            }catch(IOException|SecurityException ignored){}
            final CheatProviders.Result result=answer;
            if(!queue.post(()->{
                final java.util.ArrayList<CheatCatalog.Entry> admitted=new java.util.ArrayList<>();
                final java.util.EnumMap<CheatDiagnostics.Reason,Integer> refusals=
                    new java.util.EnumMap<>(CheatDiagnostics.Reason.class);
                if(result!=null&&!closed&&core!=0&&!linkControlsLocked()){
                    for(CheatCatalog.Entry e:result.rows){
                        if(linkControlsLocked()||closed)break;
                        CheatDiagnostics.Reason verdict=CheatDiagnostics.nativeReason(nativeCheat(core,-1,e.format,e.codes,false));
                        if(verdict==CheatDiagnostics.Reason.ACCEPTED)admitted.add(e);
                        else refusals.merge(verdict,1,Integer::sum);
                    }
                }
                runOnUiThread(()->{
                    cheatCatalogBusy=false;
                    if(previous!=null)previous.refreshing=false;
                    if(isFinishing()||isDestroyed()||!active||cart!=cheatCart||cheatBatchBusy||linkControlsLocked()){
                        if(previous!=null)previous.changed();
                        return;
                    }
                    if(result==null){
                        if(offline){consentCheatLookup(provider,cart,false,null);return;}
                        if(previous!=null){previous.refreshFailed=true;previous.changed();}
                        else{cheatMessage("No pude consultar "+provider.label);chooseCheatProvider();}
                        return;
                    }
                    String empty=CheatDiagnostics.catalogEmpty(provider.label,result.edition,result.artifact,
                        result.report,admitted.size());
                    String reasons=result.artifact==null?empty:CheatDiagnostics.explanation(result.report,admitted.size(),refusals);
                    final CheatResults fresh=new CheatResults(admitted,result.heading(),reasons,provider,cart);
                    fresh.revision=result.revision;
                    fresh.catalogStamp="\n\nFuente: "+provider.owner
                        +(result.revision==null?"":" · "+result.revision.substring(0,Math.min(12,result.revision.length())));
                    fresh.checkedAtMillis=result.checkedAtMillis;fresh.cached=offline;fresh.catalogEmpty=empty;
                    fresh.unsupportedFormat=result.report.badSyntax+
                        refusals.getOrDefault(CheatDiagnostics.Reason.NATIVE_SYNTAX,0);
                    if(previous!=null){
                        // Keep the open draft untouched until the user explicitly
                        // switches to a different validated result.
                        if(CheatResults.sameRows(previous,fresh)){
                            previous.confirmedUnchanged(fresh);
                        }else previous.pending=fresh;
                        previous.changed();return;
                    }
                    cheatDrafts.put(provider.id,fresh);
                    showCheatChoices(fresh);
                });
            }))runOnUiThread(()->{
                cheatCatalogBusy=false;
                if(previous!=null){previous.refreshing=false;previous.refreshFailed=true;previous.changed();}
            });
        },"CheatCatalogLookup").start();
    }
    private void browseCheatIndex(){browseCheatIndex("");}
    private void browseCheatIndex(String previousQuery){
        CheatSheet sheet=new CheatSheet(this,"Índice de ediciones",this::chooseCheatProvider);
        LinearLayout tools=new LinearLayout(this);tools.setGravity(Gravity.CENTER_VERTICAL);
        sheet.options.addView(tools,new LinearLayout.LayoutParams(-1,-2));
        EditText query=new EditText(this);query.setSingleLine(true);query.setTextSize(14);
        query.setTextColor(CheatSheet.TEXT);query.setHintTextColor(CheatSheet.SECONDARY);
        query.setFilters(new InputFilter[]{new InputFilter.LengthFilter(120)});
        query.setHint("Título, código o idioma");query.setMinHeight(sheet.dp(48));
        query.setImeOptions(android.view.inputmethod.EditorInfo.IME_FLAG_NO_EXTRACT_UI |
            android.view.inputmethod.EditorInfo.IME_ACTION_DONE);
        LinearLayout filters=new LinearLayout(this);filters.setGravity(Gravity.CENTER_VERTICAL);
        filters.setVisibility(previousQuery.isEmpty()?View.GONE:View.VISIBLE);
        query.setText(previousQuery);filters.addView(query,new LinearLayout.LayoutParams(0,-2,1));
        query.setOnEditorActionListener((v,action,event)->{
            if(action!=android.view.inputmethod.EditorInfo.IME_ACTION_DONE)return false;
            finishCheatTyping(sheet,query);return true;
        });
        Button toggle=sheet.button(previousQuery.isEmpty()?"Filtrar":"Ocultar filtro",()->{});
        toggle.setOnClickListener(v->{
            boolean open=filters.getVisibility()==View.VISIBLE;
            if(open)finishCheatTyping(sheet,query);
            filters.setVisibility(open?View.GONE:View.VISIBLE);
            toggle.setText(open?"Filtrar":"Ocultar filtro");
        });
        tools.addView(toggle,new LinearLayout.LayoutParams(-2,-2));
        TextView current=sheet.text(cheatIdentity,13,CheatSheet.SECONDARY);
        current.setPadding(sheet.dp(8),0,0,0);
        tools.addView(current,new LinearLayout.LayoutParams(0,-2,1));sheet.options.addView(filters,new LinearLayout.LayoutParams(-1,-2));
        sheet.trailingAction(sheet.button("Directorio GBA",()->openCheatSource(CheatIndex.DIRECTORY)));
        CheatSheet.Rows adapter=new CheatSheet.Rows(sheet,false);
        sheet.empty.setText("No hay coincidencias en el índice local.");
        sheet.list.setAdapter(adapter);
        final java.util.ArrayList<CheatIndex.Edition> matches=new java.util.ArrayList<>();
        Runnable refresh=()->{
            matches.clear();matches.addAll(CheatIndex.find(query.getText().toString()));
            java.util.ArrayList<CheatSheet.Row> rows=new java.util.ArrayList<>();
            for(CheatIndex.Edition e:matches)rows.add(new CheatSheet.Row(e.title,
                e.language+" · "+e.code+(e.matches(cheatCart)?" · instalada":"")));
            adapter.set(rows);
        };
        sheet.list.setOnItemClickListener((p,v,i,id)->{
            sheet.dialog.dismiss();showCheatEdition(matches.get(i),query.getText().toString());
        });
        watchCheatQuery(query,refresh);
        sheet.adjustForInput(filters,tools,query,()->finishCheatTyping(sheet,query));refresh.run();sheet.show();
    }
    private void watchCheatQuery(EditText query,Runnable refresh){
        query.addTextChangedListener(new android.text.TextWatcher(){
            public void beforeTextChanged(CharSequence t,int start,int count,int after){}
            public void onTextChanged(CharSequence t,int start,int before,int count){refresh.run();}
            public void afterTextChanged(android.text.Editable t){}
        });
    }
    private void finishCheatTyping(CheatSheet sheet,EditText query){
        android.view.inputmethod.InputMethodManager ime=(android.view.inputmethod.InputMethodManager)
            getSystemService(INPUT_METHOD_SERVICE);
        if(ime!=null)ime.hideSoftInputFromWindow(query.getWindowToken(),0);
        sheet.root.requestFocus();
    }
    private void showCheatEdition(CheatIndex.Edition e,String previousQuery){
        boolean same=e.matches(cheatCart);
        String explanation=same?"Esta edición coincide con tu ROM. Puedes consultar Libretro o abrir la ficha externa.":
            "No pude confirmar una coincidencia exacta con la ROM instalada. Abrir la ficha externa no aplica trucos.";
        AlertDialog.Builder dialog=new AlertDialog.Builder(this).setTitle(e.title+" · "+e.language+" · "+e.code)
            .setMessage(explanation).setNegativeButton("Volver",(d,w)->browseCheatIndex(previousQuery))
            .setOnCancelListener(d->browseCheatIndex(previousQuery))
            .setNeutralButton("Ver ficha en GameHacking",(d,w)->openCheatSource(e.source));
        if(same)dialog.setPositiveButton("Buscar en Libretro",(d,w)->offerOnlineCheatCatalog(CheatProviders.LIBRETRO));
        dialog.show();
    }
    private void openCheatSource(String url){
        try{startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(url)));}
        catch(android.content.ActivityNotFoundException e){cheatMessage("No encontré un navegador");}
    }
    private void beginCheatImport(){
        new AlertDialog.Builder(this).setTitle("Formato si el archivo no lo indica")
            .setItems(CHEAT_FORMATS,(dialog,format)->pickCheatFile(PICK_CHEATS+format))
            .setNegativeButton("Volver",(d,w)->showCheatImportOptions())
            .setOnCancelListener(d->showCheatImportOptions()).show();
    }
    private void pickCheatFile(int request){
        Intent pick=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
        try{startActivityForResult(pick,request);}
        catch(android.content.ActivityNotFoundException e){cheatMessage("No encontré un selector de archivos");}
    }
    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        if(battery.result(request,result,data))return;
        if(request<PICK_CHEATS||request>PICK_CHEATS+CHEAT_FORMATS.length)return;
        if(result!=RESULT_OK||data==null||data.getData()==null){showCheats();return;}
        final Uri uri=data.getData();final int format=request-PICK_CHEATS;
        if(format==CHEAT_FORMATS.length){readCheatList(uri,format);return;}
        new AlertDialog.Builder(this).setTitle("¿La lista es para esta edición?")
            .setMessage("Las listas de RetroArch y mGBA no acreditan la región ni la revisión. Comprueba que es para la ROM instalada. Ningún código se activará al importarlo.")
            .setPositiveButton("Mostrar lista",(d,w)->readCheatList(uri,format))
            .setNegativeButton("Cancelar",(d,w)->showCheats()).setOnCancelListener(d->showCheats()).show();
    }
    private void readCheatList(Uri uri,int format){
        if(cheatPrefs==null||linkControlsLocked()){cheatMessage("Los trucos no están disponibles ahora");return;}
        final boolean catalog=format==CHEAT_FORMATS.length;
        final CheatIndex.Cart cart=cheatCart;
        new Thread(()->{
            try(InputStream in=getContentResolver().openInputStream(uri)){
                java.util.List<CheatCatalog.Entry> entries=catalog?CheatIndex.contribution(in,cart):CheatCatalog.read(in,format);
                runOnUiThread(()->{
                    if(isFinishing()||isDestroyed())return;
                    if(entries.isEmpty())cheatMessage(catalog?"Ninguna fila coincide con esta ROM exacta":"No encontré códigos en ese formato");
                    else showCheatChoices(new CheatResults(entries,catalog?"Catálogo local · tu edición":"Trucos del archivo",null,null,cart));
                });
            }catch(IOException|SecurityException ex){
                runOnUiThread(()->{if(!isFinishing()&&!isDestroyed())cheatMessage(catalog?"No pude leer el catálogo .tsv":"No pude leer la colección");});
            }
        },"LocalCheatImport").start();
    }
    // Reopening from Trucos does not issue any new requests.
    private boolean hasCheatResultDraft(){return lastCheatResults!=null&&lastCheatResults.cart==cheatCart;}
    private void reopenCheatResults(){if(hasCheatResultDraft())showCheatChoices(lastCheatResults);}
    private void showCheatChoices(CheatResults result){
        if(result.cart!=cheatCart||linkControlsLocked()||isFinishing()||isDestroyed())return;
        lastCheatResults=result;
        final CheatSelectionSession selection=result.draft;
        final CheatSheet sheet=new CheatSheet(this,result.title,this::showCheats);
        final LinearLayout tools=new LinearLayout(this);tools.setGravity(Gravity.CENTER_VERTICAL);
        sheet.options.addView(tools,new LinearLayout.LayoutParams(-1,-2));
        final LinearLayout filters=new LinearLayout(this);filters.setGravity(Gravity.CENTER_VERTICAL);
        filters.setVisibility(selection.filtersOpen?View.VISIBLE:View.GONE);
        sheet.options.addView(filters,new LinearLayout.LayoutParams(-1,-2));
        final EditText query=new EditText(this);
        query.setSingleLine(true);query.setTextSize(14);query.setTextColor(CheatSheet.TEXT);
        query.setHintTextColor(CheatSheet.SECONDARY);query.setHint("Nombre del truco");
        query.setFilters(new InputFilter[]{new InputFilter.LengthFilter(120)});
        query.setText(selection.query);
        query.setImeOptions(android.view.inputmethod.EditorInfo.IME_FLAG_NO_EXTRACT_UI |
            android.view.inputmethod.EditorInfo.IME_ACTION_DONE);
        query.setMinHeight(sheet.dp(48));filters.addView(query,new LinearLayout.LayoutParams(0,-2,1));
        final Spinner format=new Spinner(this,Spinner.MODE_DROPDOWN);
        String[] formats=new String[CHEAT_FORMATS.length+1];formats[0]="Todos los formatos";
        System.arraycopy(CHEAT_FORMATS,0,formats,1,CHEAT_FORMATS.length);
        format.setAdapter(new ArrayAdapter<>(this,android.R.layout.simple_spinner_dropdown_item,formats));
        format.setSelection(selection.format,false);
        format.setMinimumHeight(sheet.dp(48));format.setContentDescription("Formato del código");
        filters.addView(format,new LinearLayout.LayoutParams(0,-2,1));
        final Button toggle=sheet.button(selection.filtersOpen?"Ocultar filtros":"Filtros",()->{});
        sheet.appendAction(tools,toggle);
        final Button all=sheet.button("Seleccionar todos",()->{});
        all.setContentDescription("Seleccionar todos los resultados de los filtros actuales");
        sheet.appendAction(tools,all);
        final Button none=sheet.button("Deseleccionar todos",()->{});
        none.setContentDescription("Deseleccionar todos, incluso los ocultos por filtros");
        sheet.appendAction(tools,none);
        final Runnable finishTyping=()->finishCheatTyping(sheet,query);
        toggle.setOnClickListener(v->{
            boolean open=filters.getVisibility()==View.VISIBLE;
            if(open)finishTyping.run();
            selection.filtersOpen=!open;
            filters.setVisibility(open?View.GONE:View.VISIBLE);
            toggle.setText(open?"Filtros":"Ocultar filtros");
        });
        query.setOnEditorActionListener((v,action,event)->{
            if(action!=android.view.inputmethod.EditorInfo.IME_ACTION_DONE)return false;
            finishTyping.run();return true;
        });
        final java.util.ArrayList<CheatCatalog.Entry> visible=new java.util.ArrayList<>();
        final CheatSheet.Rows adapter=new CheatSheet.Rows(sheet,true);
        adapter.checkedAt=i->selection.has(visible.get(i));sheet.list.setAdapter(adapter);
        sheet.empty.setText(CheatDiagnostics.pickerEmpty(selection.entries.size(),result.catalogEmpty));
        final TextView summary=sheet.text("",12,CheatSheet.SECONDARY);
        summary.setPadding(sheet.dp(4),0,sheet.dp(4),0);
        summary.setMaxLines(3);summary.setEllipsize(android.text.TextUtils.TruncateAt.END);
        sheet.footer.addView(summary,new LinearLayout.LayoutParams(0,-2,1));
        Button save=sheet.button("Guardar apagados",()->{
            if(selection.size()==0)return;
            sheet.dialog.dismiss();saveSelectedCheats(selection.selected());
        });
        if(result.reasons!=null||result.provider!=null){
            Button info=sheet.button("ⓘ",()->{
                if(result.reasons==null){showCheatAttribution(result);return;}
                new AlertDialog.Builder(this).setTitle("Compatibilidad de códigos").setMessage(result.reasons+result.catalogStamp)
                    .setNegativeButton(result.provider==null?null:"Fuente",(d,w)->showCheatAttribution(result))
                    .setPositiveButton("Cerrar",null).show();
            });
            info.setTextSize(19);info.setContentDescription(result.reasons==null?"Fuente y licencia":"Detalles de compatibilidad");
            sheet.headerAction(info);
        }
        final Runnable rememberViewport=()->selection.rememberViewport(visible,
            sheet.list.getFirstVisiblePosition(),sheet.list.getChildCount()==0?0:sheet.list.getChildAt(0).getTop());
        final Button checkForUpdates=sheet.button("Actualizar",()->{
            if(result.pending!=null){
                // onDismiss is posted; save the old viewport before opening the new sheet.
                rememberViewport.run();
                sheet.dialog.dismiss();
                int withdrawn=result.adopt(result.pending);
                if(withdrawn>0)cheatMessage(withdrawn+" códigos elegidos ya no están en los resultados actualizados.");
                showCheatChoices(result);
            }else consentCheatLookup(result.provider,result.cart,true,result);
        });
        if(result.provider==CheatProviders.LIBRETRO)sheet.trailingAction(checkForUpdates);
        sheet.trailingAction(save);
        Runnable updateSummary=()->{
            String freshness=result.checkedAtMillis>0?(result.cached?"\nCaché: ":"\nConsultada: ")+
                java.text.DateFormat.getDateTimeInstance(java.text.DateFormat.SHORT,java.text.DateFormat.SHORT)
                .format(new java.util.Date(result.checkedAtMillis)):"";
            summary.setAccessibilityLiveRegion(result.refreshFailed?View.ACCESSIBILITY_LIVE_REGION_POLITE:
                View.ACCESSIBILITY_LIVE_REGION_NONE);
            summary.setText(CheatDiagnostics.pickerSummary(selection.size(),selection.hiddenSelectionCount(visible),visible.size(),
                result.unsupportedFormat,freshness,result.refreshFailed));
            checkForUpdates.setText(result.refreshing?"Consultando…":result.pending!=null?"Ver nuevos":
                result.refreshFailed?"Reintentar":"Actualizar");
            checkForUpdates.setEnabled(!result.refreshing);
            save.setEnabled(selection.size()>0);none.setEnabled(selection.size()>0);
            boolean removeVisible=selection.allSelected(visible)&&visible.size()<selection.entries.size();
            all.setText(removeVisible?"Quitar visibles":"Seleccionar todos");
            all.setContentDescription(removeVisible?"Deseleccionar solo los resultados de los filtros actuales":
                "Seleccionar todos los resultados de los filtros actuales");
            all.setEnabled(!visible.isEmpty()&&(removeVisible||!selection.allSelected(visible)));
        };
        result.onRefresh=updateSummary;
        Runnable syncChecks=()->{adapter.notifyDataSetChanged();updateSummary.run();};
        Runnable refresh=()->{
            selection.query=query.getText().toString();selection.format=Math.max(0,format.getSelectedItemPosition());
            visible.clear();java.util.ArrayList<CheatSheet.Row> rows=new java.util.ArrayList<>();
            for(CheatCatalog.Entry row:selection.entries){
                if(!CheatBatch.matches(row,selection.query,selection.format-1))continue;
                visible.add(row);rows.add(new CheatSheet.Row(row.name,CHEAT_FORMATS[row.format]+
                    (row.source.isEmpty()?"":" · "+row.source)));
            }
            adapter.set(rows);updateSummary.run();
        };
        all.setOnClickListener(v->{selection.toggleVisible(visible);syncChecks.run();});
        none.setOnClickListener(v->{selection.clear();syncChecks.run();});
        sheet.list.setOnItemClickListener((parent,view,index,id)->{
            selection.toggle(visible.get(index));syncChecks.run();
        });
        format.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener(){
            public void onItemSelected(AdapterView<?> p,View v,int index,long id){refresh.run();}
            public void onNothingSelected(AdapterView<?> p){}
        });
        watchCheatQuery(query,refresh);
        sheet.adjustForInput(filters,tools,query,finishTyping,format);
        sheet.dialog.setOnDismissListener(d->{
            if(result.onRefresh!=updateSummary)return;
            result.onRefresh=null;
            rememberViewport.run();
        });
        refresh.run();sheet.show();
        sheet.list.post(()->{
            if(result.onRefresh!=updateSummary||!sheet.dialog.isShowing())return;
            int[] position=selection.viewport(visible);
            sheet.list.setSelectionFromTop(position[0],position[1]);
        });
    }
    private void showCheatAttribution(CheatResults result){
        CheatProviders.Provider provider=result.provider;
        if(provider==null)return;
        String source=provider.sourcePage(result.revision);
        String license=provider==CheatProviders.LIBRETRO?"\nhttps://creativecommons.org/licenses/by-sa/4.0/":"";
        new AlertDialog.Builder(this).setTitle("Fuente · "+provider.label)
            .setMessage(result.title+"\n"+provider.owner+"\n"+source+license)
            .setNeutralButton("Abrir fuente",(dialog,which)->openCheatSource(source))
            .setPositiveButton("Cerrar",null).show();
    }
    private void saveSelectedCheats(java.util.List<CheatCatalog.Entry> selection){
        if(selection.isEmpty()||cheatBatchBusy||savedCheats==null)return;
        if(linkControlsLocked()){cheatMessage("Los trucos no están disponibles durante Link");return;}
        final SharedPreferences prefs=cheatPrefs;
        final StoredCheats original=savedCheats;
        if(prefs==null)return;
        cheatBatchBusy=true;
        if(!queue.post(()->{
            StoredCheats updated=null;
            int saved=0,duplicates=0,invalid=0;
            boolean interrupted=false,full=false,error=false;
            try{
                StoredCheats next=StoredCheats.decode(original.encode());
                for(CheatCatalog.Entry e:selection){
                    if(closed||core==0||linkControlsLocked()){interrupted=true;break;}
                    if(next.find(e.format,e.codes)!=null){duplicates++;continue;}
                    if(nativeCheat(core,-1,e.format,e.codes,false)!=0){invalid++;continue;}
                    try{next.add(e.format,e.name,e.codes,e.source);saved++;}
                    catch(IOException failure){
                        if(failure.getMessage().contains("almacenamiento")){full=true;break;}
                        invalid++;
                    }
                }
                if(saved>0){persistSavedCheats(prefs,next);updated=next;}
            }catch(IOException failure){error=true;}
            final StoredCheats result=updated;
            final String message=error?"No pude guardar la biblioteca. No se sobrescribió la copia anterior.":"Guardados apagados: "+saved
                +(duplicates>0?" · Ya guardados: "+duplicates:"")
                +(invalid>0?" · No admitidos: "+invalid:"")
                +(full?" · No hay espacio en la biblioteca":"")
                +(interrupted?" · Importación interrumpida":"");
            runOnUiThread(()->{
                cheatBatchBusy=false;
                if(isFinishing()||isDestroyed()||prefs!=cheatPrefs)return;
                if(result!=null)savedCheats=result;
                cheatMessage(message);
                if(active&&!linkControlsLocked())showCheats();
            });
        }))cheatBatchBusy=false;
    }
    private void cheatMessage(String s){Toast.makeText(this,s,Toast.LENGTH_LONG).show();}
    // Enablement is session-only. This action never rewrites the saved cheat library.
    private void toggleSavedCheat(StoredCheats.Entry entry,boolean enable,
                                  java.util.function.Consumer<String> explain,Runnable refresh){
        if(linkControlsLocked()){explain.accept("Los trucos no están disponibles durante Link.");refresh.run();return;}
        if(cheatBatchBusy){explain.accept("Espera a que termine el cambio.");return;}
        if(queue==null||closed){explain.accept("El juego no está abierto.");return;}
        explain.accept("");
        cheatBatchBusy=true;
        if(!queue.post(()->{
            int result=-1;
            if(linkControlsLocked())result=-51;
            else if(!closed&&core!=0){
                result=LiveCheatSlots.change(ownerActiveCheats,entry.id,enable,(slot,on)->
                    nativeCheat(core,slot,on?entry.format:0,on?entry.codes:null,on));
                if(result==0)activeCheats=ownerActiveCheats.clone();
            }
            final int outcome=result;
            runOnUiThread(()->{
                cheatBatchBusy=false;
                if(isFinishing()||isDestroyed())return;
                if(linkControlsLocked()||outcome==-51)explain.accept("Los trucos no están disponibles durante Link.");
                else if(outcome==LiveCheatSlots.FULL)explain.accept("Hay 16 trucos activos. Apaga uno para activar otro.");
                else if(outcome!=0)explain.accept("No se pudo cambiar el truco.");
                else explain.accept("");
                refresh.run();
            });
        })){
            cheatBatchBusy=false;
            explain.accept("El juego no está abierto.");
        }
    }
    private void editCheat(long id){
        final StoredCheats.Entry entry=savedCheats==null?null:savedCheats.get(id);
        if(savedCheats==null||linkControlsLocked()||cheatBatchBusy)return;
        final EditText name=new EditText(this);
        name.setSingleLine(true);name.setFilters(new InputFilter[]{new InputFilter.LengthFilter(120)});
        name.setHint("Nombre del truco");name.setText(entry==null?"":entry.name);
        final Spinner format=new Spinner(this);
        format.setAdapter(new ArrayAdapter<>(this,android.R.layout.simple_spinner_dropdown_item,CHEAT_FORMATS));
        format.setSelection(entry==null?0:entry.format);
        final EditText codes=new EditText(this);
        codes.setHint("Un código por línea");codes.setMinLines(3);
        codes.setFilters(new InputFilter[]{new InputFilter.LengthFilter(8192)});
        codes.setText(entry==null?"":entry.codes);
        LinearLayout panel=new LinearLayout(this);panel.setOrientation(LinearLayout.VERTICAL);
        panel.addView(name);panel.addView(format);panel.addView(codes);
        ScrollView scroll=new ScrollView(this);scroll.addView(panel);
        final AlertDialog dialog=new AlertDialog.Builder(this).setTitle(entry==null?"Añadir código":"Editar código").setView(scroll)
            .setNegativeButton("Cancelar",(d,w)->showCheats()).setOnCancelListener(d->showCheats())
            .setNeutralButton(entry==null?null:"Borrar",null).setPositiveButton("Guardar",null).create();
        dialog.setOnShowListener(d->{
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v->{
                int f=format.getSelectedItemPosition();
                String title=name.getText().toString().trim();
                if(title.isEmpty()){name.setError("Escribe un nombre");return;}
                String normalized=CheatInput.normalize(f,codes.getText().toString());
                if(normalized==null){codes.setError("Revisa el formato de cada línea");return;}
                changeSavedCheat(entry,f,title,normalized,false,dialog);
            });
            if(entry!=null)dialog.getButton(AlertDialog.BUTTON_NEUTRAL).setOnClickListener(v->
                new AlertDialog.Builder(this).setTitle("¿Borrar este truco?")
                    .setNegativeButton("Cancelar",null)
                    .setPositiveButton("Borrar",(d2,w)->changeSavedCheat(entry,0,"","",true,dialog)).show());
        });
        dialog.show();
    }
    private void changeSavedCheat(StoredCheats.Entry entry,int format,String title,String code,boolean delete,AlertDialog editor){
        if(cheatBatchBusy||linkControlsLocked()||savedCheats==null||cheatPrefs==null)return;
        StoredCheats previous=savedCheats;
        SharedPreferences prefs=cheatPrefs;
        cheatBatchBusy=true;
        if(!queue.post(()->{
            StoredCheats done=null;String error=null;
            try{
                if(closed||core==0||linkControlsLocked())throw new IOException("Los trucos no están disponibles ahora");
                if(!delete&&nativeCheat(core,-1,format,code,false)!=0)throw new IOException("Código inválido o no admitido");
                StoredCheats next=StoredCheats.decode(previous.encode());
                if(delete){next.remove(entry.id);}
                else if(entry==null){
                    if(next.find(format,code)!=null)throw new IOException("Ya guardaste ese código");
                    next.add(format,title,code,"");
                }else{
                    boolean unchanged=entry.format==format&&entry.codes.equals(code);
                    next.edit(entry.id,format,title,code,unchanged?entry.source:"");
                }
                persistSavedCheats(prefs,next);
                if(entry!=null)stopActiveCheat(entry.id);
                done=next;
            }catch(IOException e){error=e.getMessage();}
            final StoredCheats result=done;final String failure=error;
            runOnUiThread(()->{
                cheatBatchBusy=false;
                if(isFinishing()||isDestroyed()||prefs!=cheatPrefs)return;
                if(result==null){cheatMessage(failure==null?"No pude guardar el truco":failure);return;}
                savedCheats=result;
                editor.dismiss();
                cheatMessage(delete?"Truco borrado":"Guardado apagado");
                showCheats();
            });
        }))cheatBatchBusy=false;
    }

    private String readCoverCredits(){
        try(InputStream in=getAssets().open("COVER-CREDITS.txt"); ByteArrayOutputStream out=new ByteArrayOutputStream()){
            byte[] block=new byte[1024];
            for(int n;(n=in.read(block))!=-1;){
                if(n>16384-out.size())return null;
                out.write(block,0,n);
            }
            return out.toString("UTF-8");
        }catch(IOException e){return null;}
    }

    private boolean mayUseLanLink(){
        return LAN_LINK_MENU&&lanOptIn!=null&&lanOptIn.permits(active&&!closed&&!isFinishing()&&!isDestroyed());
    }
    private void showExperimentalLink(){
        if(!LAN_LINK_MENU||lanOptIn==null||!active||closed)return;
        if(lanOptIn.isEnabled()){
            if(lanPanel==null)lanPanel=new DirectLanPanel(this,new DirectLanPanel.Peer(){
                @Override public void paired(int role,DirectLanWire wire,java.util.function.Consumer<String> result){
                    if(mayUseLanLink())startAuthenticatedLink(role,new DirectLanChannel(wire),DirectCableAttempt.Transport.WIFI,result);
                    else{wire.close();result.accept("Enlace Wi-Fi cancelado.");}
                }
                @Override public void stopped(){stopLanLink();}
                @Override public boolean leftByUser(){return leaveLinkByUser(DirectCableAttempt.Transport.WIFI);}
            },this::mayUseLanLink,this::disableLanLink);
            lanPanel.showMenu();
            return;
        }
        new AlertDialog.Builder(this).setTitle("Link Wi‑Fi experimental")
            .setMessage("Solo en la misma red local y con el juego abierto. Activarlo no inicia una conexión. Para jugar, crea una invitación o usa la de otra persona. Algunos juegos pueden no funcionar.")
            .setNegativeButton("Volver",null)
            .setPositiveButton("Activar para este juego",(d,w)->{
                if(!active||closed||isFinishing()||isDestroyed())return;
                lanOptIn.setEnabled(true);
                getPreferences(MODE_PRIVATE).edit().putBoolean(LAN_LINK_OPT_IN,true).apply();
                showExperimentalLink();
            }).show();
    }
    private void disableLanLink(){
        if(lanOptIn==null)return;
        lanOptIn.setEnabled(false);
        getPreferences(MODE_PRIVATE).edit().putBoolean(LAN_LINK_OPT_IN,false).apply();
        if(lanPanel!=null){lanPanel.destroy();lanPanel=null;}
        if(coopPanel!=null){coopPanel.destroy();coopPanel=null;}
        if(queue!=null)queue.post(this::stopCoop);
        stopLanLink();
        Toast.makeText(this,"Link Wi‑Fi desactivado",Toast.LENGTH_SHORT).show();
    }
    private void showBluetoothLink(){
        if(!active||closed||!ClassicLinkPanel.available(this))return;
        if(coopOwner!=null || (cable.running()||cableAttempt.starting()) &&
           (bluetoothPanel==null||!bluetoothPanel.ownsCable())){
            Toast.makeText(this,"Cierra el otro enlace antes de usar Bluetooth.",Toast.LENGTH_SHORT).show();
            return;
        }
        if(bluetoothPanel==null)bluetoothPanel=new ClassicLinkPanel(this,
            ()->active&&!closed&&!isFinishing(),(role,channel,result)->
                startAuthenticatedLink(role,channel,DirectCableAttempt.Transport.BLUETOOTH,result),
                ()->leaveLinkByUser(DirectCableAttempt.Transport.BLUETOOTH));
        bluetoothPanel.show();
    }
    @Override public void onRequestPermissionsResult(int code,String[] names,int[] grants){
        super.onRequestPermissionsResult(code,names,grants);
        if(code==ClassicLinkPanel.REQUEST && bluetoothPanel!=null)bluetoothPanel.result();
    }
    private void showSaveMenu(){
        input.cancelTouch();
        java.util.ArrayList<PlayerMenu.Item> cards=new java.util.ArrayList<>();
        cards.add(new PlayerMenu.Item("Partidas","Partidas",PlayerMenu.Icon.SAVE,this::showPartidas));
        cards.add(new PlayerMenu.Item("Trucos","Trucos del juego",PlayerMenu.Icon.CHEAT,this::showCheats));
        if(LAN_LINK_MENU)cards.add(new PlayerMenu.Item("Link","Link Wi-Fi experimental",PlayerMenu.Icon.LINK,this::showExperimentalLink));
        if(ClassicLinkPanel.available(this))cards.add(new PlayerMenu.Item("Bluetooth","Link Bluetooth experimental",PlayerMenu.Icon.LINK,this::showBluetoothLink));
        if(coopMenuEligible())cards.add(new PlayerMenu.Item("Co‑op","Jugar juntos por Wi-Fi",PlayerMenu.Icon.LINK,this::showCoopMenu));
        cards.add(new PlayerMenu.Item("Mandos","Mandos y accesorios",PlayerMenu.Icon.PAD,this::showAccessories));
        cards.add(new PlayerMenu.Item("Sonido","Sonido",PlayerMenu.Icon.SOUND,this::showPlayback));
        cards.add(new PlayerMenu.Item("Info","Acerca del juego",PlayerMenu.Icon.INFO,this::showGameInfo));
        new PlayerMenu(this).show(cards.toArray(new PlayerMenu.Item[0]));
    }
    private void showPartidas(){
        boolean available=!linkControlsLocked();
        String blocked=available?"":"No disponible durante Link";
        new CompactPlayerDialog(this,"Partidas").show(
            new CompactPlayerDialog.Action("Guardar rápido",blocked,available,()->stateAction(-1,false)),
            new CompactPlayerDialog.Action("Cargar rápido",blocked,available,()->stateAction(-1,true)),
            new CompactPlayerDialog.Action("Guardar en ranura",blocked,available,()->pickSlot(false)),
            new CompactPlayerDialog.Action("Cargar ranura",blocked,available,()->pickSlot(true)),
            new CompactPlayerDialog.Action("Cargar autoguardado",blocked,available,()->stateAction(0,true)),
            new CompactPlayerDialog.Action(resumeOnOpen?"Desactivar reanudación":"Activar reanudación",
                resumeOnOpen?"Reanuda el último estado al abrir":"Abre el cartucho sin cargar un estado",
                true,()->{
                    resumeOnOpen=!resumeOnOpen;
                    getPreferences(MODE_PRIVATE).edit().putBoolean(RESUME_ON_OPEN,resumeOnOpen).apply();
                    showPartidas();
                }),
            new CompactPlayerDialog.Action("Exportar guardado del cartucho",
                available?"Crea una copia .sav, no un estado del juego":blocked,available,this::exportBattery));
    }
    private void exportBattery(){
        if(linkControlsLocked()){
            Toast.makeText(this,"Desconecta Link antes de exportar el guardado",Toast.LENGTH_SHORT).show();
            return;
        }
        battery.offer(queue,()->linkControlsLocked()?0:core);
    }
    private void showAccessories(){
        new CompactPlayerDialog(this,"Mandos y accesorios").showSections(
            new CompactPlayerDialog.Section("Cómo jugar",
                new CompactPlayerDialog.Action("Controles táctiles","En pantalla",true,this::showTouchMenu),
                new CompactPlayerDialog.Action("Mando físico",gamepad==null?"Botones y ejes":gamepad.summary(),true,
                    ()->{if(gamepad!=null)gamepad.show(()->{input.clearAt(SystemClock.uptimeMillis());display.invalidate();});})),
            new CompactPlayerDialog.Section("Accesorios del cartucho",
                new CompactPlayerDialog.Action("Sensor solar","",true,()->DirectSolar.offer(this,queue,()->core)),
                new CompactPlayerDialog.Action("Vibración","",true,()->rumble.offer(this,queue,()->core)),
                new CompactPlayerDialog.Action("Movimiento","Giroscopio e inclinación",true,()->motion.offer(queue,()->core))));
    }
    private void showPlayback(){
        new CompactPlayerDialog(this,"Sonido").show(new CompactPlayerDialog.Action(
            showSound?"Silenciar audio":"Activar audio",showSound?"Audio activado":"Audio silenciado",true,
            ()->{showSound=!showSound;setSoundActive(active);}));
    }
    private void showGameInfo(){
        final String credits=readCoverCredits();
        new AlertDialog.Builder(this).setTitle("Acerca del juego")
            .setMessage(credits==null?"Juego de GBA generado con GBA2APK Maker.":credits)
            .setPositiveButton("Cerrar",null).show();
    }
    private void pickSlot(boolean load){
        queue.post(()->{
            final SlotPreviewStore.Entry[] entries=new SlotPreviewStore.Entry[5];
            for(int i=0;i<entries.length;i++)
                entries[i]=slots==null?new SlotPreviewStore.Entry(i+1,0,false,null):slots.get(i+1);
            runOnUiThread(()->{
                if(!isFinishing()&&!isDestroyed())new SlotPicker(this,entries,load,slot->stateAction(slot,load)).show();
            });
        });
    }
    private void stateAction(int slot,boolean load){
        if(linkControlsLocked()){cheatMessage("Los estados no están disponibles durante Link");return;}
        queue.post(()->{
            final int result=core==0||closed||linkControlsLocked()?3:load?nativeLoad(core,slot):nativeSave(core,slot);
            if(result==0){
                if(load)fresh=false;
                else if(slot>0&&slots!=null)slots.record(slot,fresh?pixels:null);
            }
            runOnUiThread(()->{
                if(isFinishing()||isDestroyed())return;
                String message=result==0?(load?"Partida cargada":"Partida guardada"):
                    result==1?"Ranura vacía":result==4?"El estado pertenece a otro cartucho":"No se pudo completar la operación";
                Toast.makeText(this,message,Toast.LENGTH_SHORT).show();
            });
        });
    }
    private static final String PAD_PREF="profile-v1";
    private PadSettings readPad(){
        return PadSettings.decode(getSharedPreferences("touch-controls",MODE_PRIVATE).getString(PAD_PREF,null));
    }
    private void savePad(PadSettings settings){
        getSharedPreferences("touch-controls",MODE_PRIVATE).edit().putString(PAD_PREF,settings.encode()).apply();
    }
    private void showTouchMenu(){
        input.cancelTouch();
        display.clearStick();
        PadSettings profile=display.settings;
        new CompactPlayerDialog(this,"Controles táctiles").showSections(
            new CompactPlayerDialog.Section("En pantalla",
                new CompactPlayerDialog.Action("Mover controles","",true,()->display.startEdit()),
                new CompactPlayerDialog.Action(profile.stick?"Usar cruceta":"Usar joystick",
                    profile.stick?"Actual: joystick":"Actual: cruceta",true,
                    ()->{profile.stick=!profile.stick;savePad(profile);display.invalidate();})),
            new CompactPlayerDialog.Section("Apariencia",
                new CompactPlayerDialog.Action("Tema y colores",PadSettings.THEMES[profile.theme],true,
                    ()->new AlertDialog.Builder(this).setTitle("Tema y colores")
                        .setSingleChoiceItems(PadSettings.THEMES,profile.theme,(picker,theme)->{
                            profile.theme=theme;savePad(profile);display.invalidate();picker.dismiss();
                        }).setNegativeButton("Volver",null).show())),
            new CompactPlayerDialog.Section("Restablecer",
                new CompactPlayerDialog.Action("Restablecer controles","",true,
                    ()->new AlertDialog.Builder(this).setTitle("Restablecer controles")
                        .setMessage("Se restaurarán las posiciones, la cruceta y los colores originales.")
                        .setPositiveButton("Restablecer",(confirm,button)->display.setPad(new PadSettings(),true))
                        .setNegativeButton("Cancelar",null).show())));
    }
    @Override public void onBackPressed(){
        if(display!=null&&display.editing){display.finishEdit(false);return;}
        super.onBackPressed();
    }
    private final class Display extends View {
        private final Paint paint=new Paint();
        private final int[] dirs={UP,DOWN,LEFT,RIGHT};
        private final String[] arrows={"↑","↓","←","→"};
        private final Rect gameRect=new Rect();
        private boolean canvasReported;
        private PadSettings settings=readPad(), beforeEdit;
        private PadLayout layout=new PadLayout(0,0,settings);
        private final RectF touchMenuHit=new RectF(),speedHit=new RectF(),cheatsHit=new RectF();
        private boolean editing;
        private ToolbarGeometry toolbar=new ToolbarGeometry(0,0,1);
        private int speedPointer=-1;
        private boolean speedCaptured,speedArmed;
        private float speedDownX,speedDownY;
        private final Runnable longSpeed=()->{
            if(speedArmed && active && !closed && !editing){
                speedArmed=false;
                performHapticFeedback(HapticFeedbackConstants.LONG_PRESS);
                selectSpeed();
            }
        };
        private int dragId=-1, dragTarget=-1, stickId=-1;
        private float dragX,dragY,dragStartX,dragStartY,stickX,stickY;
        void setPad(PadSettings profile,boolean persist){
            settings=profile;layout=new PadLayout(getWidth(),getHeight(),settings);
            if(persist)savePad(settings);
            input.cancelTouch();clearStick();invalidate();
        }
        void clearStick(){stickId=-1;stickX=stickY=0;}
        void cancelSpeed(){
            removeCallbacks(longSpeed);
            speedPointer=-1;speedCaptured=speedArmed=false;
        }
        private void drawFastForward(Canvas c,float radius){
            final boolean fast=activeSpeed!=FramePacer.NORMAL;
            float cx=speedHit.centerX(),cy=speedHit.centerY();
            paint.setColor(fast?0xf532737a:0xe3282835);
            c.drawCircle(cx,cy,radius,paint);
            paint.setColor(Color.WHITE);
            for(int i=0;i<2;i++){
                float left=cx+radius*(-.52f+i*.49f);
                fastIcon.reset();
                fastIcon.moveTo(left,cy-radius*.35f);
                fastIcon.lineTo(left+radius*.57f,cy);
                fastIcon.lineTo(left,cy+radius*.35f);
                fastIcon.close();
                c.drawPath(fastIcon,paint);
            }
        }
        private final Path fastIcon=new Path();
        private void setToolbarHit(RectF bounds,float x,float y,float touch){
            float r=touch/2f;bounds.set(x-r,y-r,x+r,y+r);
        }
        private void layoutToolbar(){
            ToolbarGeometry g=toolbar=new ToolbarGeometry(getWidth(),getHeight(),getResources().getDisplayMetrics().density,!editing);
            setToolbarHit(saveMenuHit,g.x(0),g.centerY,g.hit);
            setToolbarHit(touchMenuHit,g.x(-1),g.centerY,g.hit);
            setToolbarHit(speedHit,g.x(1),g.centerY,g.hit);
            setToolbarHit(cheatsHit,g.x(2),g.centerY,g.hit);
            if(editing)saveMenuHit.inset(-g.hit*.35f,0);
        }
        private void drawToolbarIcons(Canvas c,float radius){
            float cx=saveMenuHit.centerX(),cy=saveMenuHit.centerY();
            paint.setColor(0xe3282835);c.drawCircle(cx,cy,radius,paint);
            paint.setColor(Color.WHITE);
            for(int i=-1;i<=1;i++){
                float y=cy+i*radius*.32f;
                c.drawRoundRect(cx-radius*.45f,y-radius*.06f,cx+radius*.45f,y+radius*.06f,
                    radius*.06f,radius*.06f,paint);
            }
            cx=touchMenuHit.centerX();cy=touchMenuHit.centerY();
            paint.setColor(0xe3282835);c.drawCircle(cx,cy,radius,paint);
            paint.setColor(Color.WHITE);
            c.drawRoundRect(cx-radius*.62f,cy-radius*.35f,cx+radius*.62f,cy+radius*.35f,
                radius*.20f,radius*.20f,paint);
            paint.setColor(0xff282835);
            c.drawRect(cx-radius*.43f,cy-radius*.08f,cx-radius*.12f,cy+radius*.08f,paint);
            c.drawRect(cx-radius*.35f,cy-radius*.16f,cx-radius*.20f,cy+radius*.16f,paint);
            c.drawCircle(cx+radius*.22f,cy+radius*.09f,radius*.08f,paint);
            c.drawCircle(cx+radius*.40f,cy-radius*.09f,radius*.08f,paint);
            cx=cheatsHit.centerX();cy=cheatsHit.centerY();
            paint.setColor(0xe3282835);c.drawCircle(cx,cy,radius,paint);
            paint.setColor(linkControlsLocked()?0xff8f9bab:0xff9fdfff);
            cheatIcon.rewind();
            cheatIcon.moveTo(cx+radius*.12f,cy-radius*.65f);
            cheatIcon.lineTo(cx-radius*.46f,cy+radius*.08f);
            cheatIcon.lineTo(cx-radius*.05f,cy+radius*.08f);
            cheatIcon.lineTo(cx-radius*.12f,cy+radius*.65f);
            cheatIcon.lineTo(cx+radius*.46f,cy-radius*.08f);
            cheatIcon.lineTo(cx+radius*.05f,cy-radius*.08f);
            cheatIcon.close();c.drawPath(cheatIcon,paint);
        }
        private final Path cheatIcon=new Path();
        void startEdit(){
            beforeEdit=settings;
            editing=true;layoutToolbar();setPad(settings.copy(),false);
            sendAccessibilityEvent(AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED);
            Toast.makeText(DirectActivity.this,"Arrastra cada control y toca GUARDAR. Atrás cancela.",Toast.LENGTH_LONG).show();
        }
        void finishEdit(boolean keep){
            editing=false;layoutToolbar();dragId=dragTarget=-1;
            setPad(keep?settings:beforeEdit,keep);
            beforeEdit=null;
            sendAccessibilityEvent(AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED);
        }
        boolean editTouch(MotionEvent e){
            int action=e.getActionMasked(), index=e.getActionIndex();
            if(action==MotionEvent.ACTION_CANCEL){
                if(dragTarget>=0)settings.move(dragTarget,dragStartX,dragStartY);
                dragId=dragTarget=-1;invalidate();return true;
            }
            if(action==MotionEvent.ACTION_DOWN){
                float x=e.getX(),y=e.getY();
                if(saveMenuHit.contains(x,y)){finishEdit(true);return true;}
                dragTarget=layout.targetAt(x,y);
                if(dragTarget<0)return true;
                dragId=e.getPointerId(0);
                dragStartX=settings.x[dragTarget];dragStartY=settings.y[dragTarget];
                dragX=x-(dragTarget==PadSettings.PAD?layout.padX():layout.x(dragTarget));
                dragY=y-(dragTarget==PadSettings.PAD?layout.padY():layout.y(dragTarget));
            }else if(action==MotionEvent.ACTION_MOVE && dragId>=0){
                int pointer=e.findPointerIndex(dragId);
                if(pointer>=0){
                    float radiusY=dragTarget==PadSettings.PAD?layout.padRadius():layout.ry(dragTarget);
                    layout.move(dragTarget,e.getX(pointer)-dragX,
                        Math.max(saveMenuHit.bottom+radiusY,e.getY(pointer)-dragY));
                }
            }else if((action==MotionEvent.ACTION_UP||action==MotionEvent.ACTION_POINTER_UP)&&
                     e.getPointerId(index)==dragId){
                if(layout.clashes(dragTarget)){
                    settings.move(dragTarget,dragStartX,dragStartY);
                    Toast.makeText(DirectActivity.this,"Deja libre el centro de los demás controles.",Toast.LENGTH_SHORT).show();
                }
                dragId=dragTarget=-1;
            }
            invalidate();return true;
        }
        private final HashMap<Integer,Integer> pointers=new HashMap<>();
        @Override protected void onSizeChanged(int w,int h,int ow,int oh){
            layout=new PadLayout(w,h,settings);layoutToolbar();
            cancelSpeed();clearStick();dragId=dragTarget=-1;
            input.cancelTouch();
        }
        Display(){
            super(DirectActivity.this);
            paint.setFilterBitmap(false);
            setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_YES);
        }
        private static final int TOUCH=1, MENU=2, FAST=3, CHEATS=4, NONE=-1;
        private int accessibilityFocus=NONE, hovered=NONE;
        private RectF toolbarBounds(int id){
            if(id==MENU)return saveMenuHit;
            if(editing)return null;
            return id==TOUCH?touchMenuHit:id==FAST?speedHit:id==CHEATS?cheatsHit:null;
        }
        private CharSequence toolbarLabel(int id){
            if(id==TOUCH)return "Controles táctiles";
            if(id==MENU)return editing?"Guardar controles":"Menú del juego";
            if(id==CHEATS)return "Abrir trucos";
            return activeSpeed==FramePacer.NORMAL?"Avance rápido desactivado":"Avance rápido activado";
        }
        private void toolbarEvent(int id,int type){
            if(id==NONE||getParent()==null)return;
            AccessibilityEvent ev=AccessibilityEvent.obtain(type);
            ev.setPackageName(getContext().getPackageName());
            ev.setClassName("android.widget.Button");
            ev.setContentDescription(toolbarLabel(id));
            ev.setSource(this,id);
            ev.setEnabled(isEnabled());
            getParent().requestSendAccessibilityEvent(this,ev);
        }
        private final AccessibilityNodeProvider toolbarNodes=new AccessibilityNodeProvider(){
            @Override public AccessibilityNodeInfo createAccessibilityNodeInfo(int id){
                if(id==NONE){
                    AccessibilityNodeInfo host=AccessibilityNodeInfo.obtain(Display.this);
                    Display.this.onInitializeAccessibilityNodeInfo(host);
                    if(!editing)host.addChild(Display.this,TOUCH);
                    host.addChild(Display.this,MENU);
                    if(!editing){
                        host.addChild(Display.this,FAST);
                        host.addChild(Display.this,CHEATS);
                    }
                    return host;
                }
                RectF region=toolbarBounds(id);
                if(region==null||region.isEmpty())return null;
                AccessibilityNodeInfo node=AccessibilityNodeInfo.obtain();
                node.setSource(Display.this,id);node.setParent(Display.this);
                node.setPackageName(getContext().getPackageName());
                node.setClassName("android.widget.Button");
                node.setContentDescription(toolbarLabel(id));
                node.setVisibleToUser(isShown());
                node.setEnabled(isEnabled());node.setFocusable(true);node.setClickable(true);
                node.setAccessibilityFocused(accessibilityFocus==id);
                node.addAction(AccessibilityNodeInfo.ACTION_CLICK);
                node.addAction(accessibilityFocus==id?AccessibilityNodeInfo.ACTION_CLEAR_ACCESSIBILITY_FOCUS:
                    AccessibilityNodeInfo.ACTION_ACCESSIBILITY_FOCUS);
                if(id==FAST){
                    node.setLongClickable(true);
                    node.addAction(new AccessibilityNodeInfo.AccessibilityAction(
                        AccessibilityNodeInfo.ACTION_LONG_CLICK,"Elegir velocidad"));
                }
                Rect bounds=new Rect();region.roundOut(bounds);node.setBoundsInParent(bounds);
                int[] xy=new int[2];getLocationOnScreen(xy);bounds.offset(xy[0],xy[1]);node.setBoundsInScreen(bounds);
                return node;
            }
            @Override public AccessibilityNodeInfo findFocus(int focus){
                return focus==AccessibilityNodeInfo.FOCUS_ACCESSIBILITY&&accessibilityFocus!=NONE?
                    createAccessibilityNodeInfo(accessibilityFocus):null;
            }
            @Override public boolean performAction(int id,int action,Bundle args){
                if(toolbarBounds(id)==null)return false;
                if(action==AccessibilityNodeInfo.ACTION_ACCESSIBILITY_FOCUS&&accessibilityFocus!=id){
                    toolbarEvent(accessibilityFocus,AccessibilityEvent.TYPE_VIEW_ACCESSIBILITY_FOCUS_CLEARED);
                    accessibilityFocus=id;toolbarEvent(id,AccessibilityEvent.TYPE_VIEW_ACCESSIBILITY_FOCUSED);
                    return true;
                }
                if(action==AccessibilityNodeInfo.ACTION_CLEAR_ACCESSIBILITY_FOCUS&&accessibilityFocus==id){
                    accessibilityFocus=NONE;toolbarEvent(id,AccessibilityEvent.TYPE_VIEW_ACCESSIBILITY_FOCUS_CLEARED);
                    return true;
                }
                if(action==AccessibilityNodeInfo.ACTION_CLICK){
                    if(id==MENU){if(editing)finishEdit(true);else showSaveMenu();}
                    else if(id==TOUCH)showTouchMenu();
                    else if(id==FAST)toggleSpeed();
                    else if(id==CHEATS)showCheats();
                    toolbarEvent(id,AccessibilityEvent.TYPE_VIEW_CLICKED);
                    return true;
                }
                if(id==FAST&&action==AccessibilityNodeInfo.ACTION_LONG_CLICK){
                    selectSpeed();toolbarEvent(id,AccessibilityEvent.TYPE_VIEW_LONG_CLICKED);return true;
                }
                return false;
            }
        };
        @Override public AccessibilityNodeProvider getAccessibilityNodeProvider(){return toolbarNodes;}
        @Override public boolean dispatchHoverEvent(MotionEvent event){
            AccessibilityManager manager=(AccessibilityManager)getContext().getSystemService(ACCESSIBILITY_SERVICE);
            if(manager!=null&&manager.isTouchExplorationEnabled()){
                int next=NONE;
                if(event.getActionMasked()!=MotionEvent.ACTION_HOVER_EXIT)
                    for(int i=TOUCH;i<=CHEATS;i++){
                        RectF hit=toolbarBounds(i);
                        if(hit!=null&&hit.contains(event.getX(),event.getY())){next=i;break;}
                    }
                if(next!=hovered){
                    toolbarEvent(next,AccessibilityEvent.TYPE_VIEW_HOVER_ENTER);
                    toolbarEvent(hovered,AccessibilityEvent.TYPE_VIEW_HOVER_EXIT);
                    hovered=next;
                }
                if(next!=NONE)return true;
            }
            return super.dispatchHoverEvent(event);
        }
        @Override protected void onDraw(Canvas c){
            c.drawColor(Color.BLACK);
            float scale=Math.min(getWidth()/240f,getHeight()/160f);
            int w=(int)(240*scale),h=(int)(160*scale);
            int x=(getWidth()-w)/2,y=(getHeight()-h)/2;
            gameRect.set(x,y,x+w,y+h);
            synchronized(bitmapLock){
                if(fresh)c.drawBitmap(game,null,gameRect,paint);
            }
            if(!fresh){
                paint.setColor(Color.WHITE);
                paint.setTextSize(20);
                c.drawText(status,16,32,paint);
            }
            int held=editing?0:input.held();
            paint.setTextAlign(Paint.Align.CENTER);
            float base=Math.min(getWidth(),getHeight());
            for(int i=0;i<layout.count();i++){
                float cx=layout.x(i),cy=layout.y(i),rx=layout.rx(i),ry=layout.ry(i);
                paint.setColor(settings.color(dragTarget==i||(held&layout.button(i))!=0));
                if(layout.round(i))c.drawCircle(cx,cy,rx,paint);
                else c.drawRoundRect(cx-rx,cy-ry,cx+rx,cy+ry,ry*.35f,ry*.35f,paint);
                paint.setColor(Color.WHITE);
                paint.setTextSize(base*(layout.round(i)?.067f:.043f));
                c.drawText(layout.label(i),cx,cy-(paint.ascent()+paint.descent())/2,paint);
            }
            float pX=layout.padX(),pY=layout.padY(),r=layout.padRadius();
            paint.setColor(settings.color(dragTarget==PadSettings.PAD));
            c.drawCircle(pX,pY,r,paint);
            if(settings.stick){
                float dx=stickId<0?0:stickX-pX,dy=stickId<0?0:stickY-pY;
                float length=(float)Math.hypot(dx,dy);
                if(length>r*.58f){dx*=r*.58f/length;dy*=r*.58f/length;}
                paint.setColor(settings.accent());
                c.drawCircle(pX+dx,pY+dy,r*.32f,paint);
            }else{
                paint.setTextSize(base*.066f);
                for(int i=0;i<dirs.length;i++){
                    float dx=(i==2?-.55f:i==3?.55f:0)*r;
                    float dy=(i==0?-.55f:i==1?.55f:0)*r;
                    paint.setColor((held&dirs[i])!=0?settings.accent():Color.WHITE);
                    c.drawText(arrows[i],pX+dx,pY+dy-(paint.ascent()+paint.descent())/2,paint);
                }
            }
            if(editing){
                float middle=saveMenuHit.centerY(),radius=toolbar.radius;
                paint.setColor(0xe3282835);
                c.drawRoundRect(saveMenuHit.left,middle-radius,saveMenuHit.right,middle+radius,radius,radius,paint);
                paint.setColor(Color.WHITE);
                paint.setTextSize(radius*.78f);
                c.drawText("GUARDAR",saveMenuHit.centerX(),middle-(paint.ascent()+paint.descent())/2,paint);
            }else{
                drawToolbarIcons(c,toolbar.radius);
                drawFastForward(c,toolbar.radius);
            }
            paint.setTextAlign(Paint.Align.LEFT);
            if(fresh && !canvasReported){canvasReported=true;drawn=true;Log.i(TAG,"First mGBA bitmap drawn on Android Canvas");setSoundActive(active);}
        }
        @Override public boolean onTouchEvent(MotionEvent e){
            if(editing)return editTouch(e);
            int action=e.getActionMasked(),index=e.getActionIndex();
            if(action==MotionEvent.ACTION_CANCEL){
                cancelSpeed();input.cancelTouch();clearStick();invalidate();return true;
            }
            if(action==MotionEvent.ACTION_DOWN && saveMenuHit.contains(e.getX(),e.getY())){
                performClick();showSaveMenu();return true;
            }
            if(action==MotionEvent.ACTION_DOWN && cheatsHit.contains(e.getX(),e.getY())){
                performClick();showCheats();return true;
            }
            if(action==MotionEvent.ACTION_DOWN && speedHit.contains(e.getX(),e.getY())){
                input.cancelTouch();clearStick();
                speedPointer=e.getPointerId(index);
                speedDownX=e.getX(index);speedDownY=e.getY(index);
                speedCaptured=speedArmed=true;
                postDelayed(longSpeed,ViewConfiguration.getLongPressTimeout());
                return true;
            }
            if(speedCaptured){
                if(action==MotionEvent.ACTION_MOVE && speedArmed){
                    int pointer=e.findPointerIndex(speedPointer);
                    float slop=ViewConfiguration.get(getContext()).getScaledTouchSlop();
                    if(pointer<0 || !speedHit.contains(e.getX(pointer),e.getY(pointer)) ||
                          Math.abs(e.getX(pointer)-speedDownX)>slop || Math.abs(e.getY(pointer)-speedDownY)>slop){
                        speedArmed=false;removeCallbacks(longSpeed);
                    }
                }else if((action==MotionEvent.ACTION_UP||action==MotionEvent.ACTION_POINTER_UP) &&
                           e.getPointerId(index)==speedPointer){
                    boolean tap=speedArmed && speedHit.contains(e.getX(index),e.getY(index));
                    speedArmed=false;
                    removeCallbacks(longSpeed);
                    if(tap){performClick();toggleSpeed();}
                }
                if(action==MotionEvent.ACTION_UP)cancelSpeed();
                return true;
            }
            if(action==MotionEvent.ACTION_DOWN && touchMenuHit.contains(e.getX(),e.getY())){
                performClick();showTouchMenu();return true;
            }
            if(action==MotionEvent.ACTION_DOWN)clearStick();
            if(settings.stick&&(action==MotionEvent.ACTION_DOWN||action==MotionEvent.ACTION_POINTER_DOWN)
               &&stickId<0&&layout.targetAt(e.getX(index),e.getY(index))==PadSettings.PAD)
                stickId=e.getPointerId(index);
            if((action==MotionEvent.ACTION_UP||action==MotionEvent.ACTION_POINTER_UP)&&e.getPointerId(index)==stickId)
                clearStick();
            pointers.clear();
            for(int i=0;i<e.getPointerCount();i++){
                if(i==index&&(action==MotionEvent.ACTION_UP||action==MotionEvent.ACTION_POINTER_UP))continue;
                float tx=e.getX(i),ty=e.getY(i);
                int bit;
                if(e.getPointerId(i)==stickId){
                    stickX=tx;stickY=ty;
                    bit=layout.padDirections(tx,ty,true);
                }else if(settings.stick&&layout.targetAt(tx,ty)==PadSettings.PAD)bit=0;
                else bit=layout.buttonAt(tx,ty);
                if(bit!=0)pointers.put(e.getPointerId(i),bit);
            }
            input.touches(pointers);
            if(action==MotionEvent.ACTION_UP)performClick();
            invalidate();
            return true;
        }
        @Override public boolean performClick(){super.performClick();return true;}
    }
}
