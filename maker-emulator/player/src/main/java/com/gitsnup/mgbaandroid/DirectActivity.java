package com.gitsnup.mgbaandroid;

import android.app.Activity;
import android.app.AlertDialog;
import android.widget.*;
import android.content.SharedPreferences;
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
    private final FramePacer pacer=new FramePacer();
    private static final int[] SPEEDS={1,2,4,6,8,10};
    private static final String[] SPEED_LABELS={"0.5×","1×","2×","3×","4×","5×"};
    private volatile int activeSpeed=FramePacer.NORMAL;
    private int preferredSpeed=4;
    private long nextAuto;
    private DirectAudio audio;
    private final short[] pcm=new short[DirectAudio.MAX_FRAMES*DirectAudio.CHANNELS];
    private boolean showSound=true;
    private boolean audioCapture;
    private boolean drawn;
    private void setSoundActive(boolean requested){
        final boolean enable=requested && showSound && drawn && activeSpeed==FramePacer.NORMAL;
        audio.setActive(enable);
        queue.post(()->{
            if(core==0 || closed)return;
            audioCapture=enable;
            nativeAudioEnable(core,enable);
        });
    }
    private void toggleSpeed(){
        int nextRate=activeSpeed==FramePacer.NORMAL?preferredSpeed:FramePacer.NORMAL;
        activeSpeed=nextRate;
        setSoundActive(active);
        queue.post(()->pacer.reset(SystemClock.uptimeMillis(),nextRate));
        String label=SPEED_LABELS[java.util.Arrays.binarySearch(SPEEDS,nextRate)];
        Toast.makeText(this,"Velocidad "+label,Toast.LENGTH_SHORT).show();
    }
    private void selectSpeed(){
        input.cancelTouch();
        new AlertDialog.Builder(this).setTitle("Velocidad alternativa")
            .setSingleChoiceItems(SPEED_LABELS,java.util.Arrays.binarySearch(SPEEDS,preferredSpeed),(dialog,which)->{
                preferredSpeed=SPEEDS[which];
                getPreferences(MODE_PRIVATE).edit().putInt("preferred_speed",preferredSpeed).apply();
                if(activeSpeed!=FramePacer.NORMAL)toggleSpeed();
                dialog.dismiss();
            }).setNegativeButton("Volver",null).show();
    }
    private final RectF saveMenuHit=new RectF();
    private boolean reported;
    private final Runnable tick=new Runnable(){
        @Override public void run(){
            if(!active || closed || core==0)return;
            int frame=nativeFrame(core,input.frame(),pixels);
            if(frame<0){active=false; status="Falló la ejecución del cuadro";display.postInvalidate();return;}
            synchronized(bitmapLock){game.setPixels(pixels,0,240,0,0,240,160);fresh=true;}
            if(!reported){reported=true;Log.i(TAG,"Decoded first mGBA frame "+frame);}
            long now=SystemClock.uptimeMillis();
            if(now>=nextAuto){
                if(nextAuto!=0)nativeSave(core,0);
                nextAuto=now+30_000;
            }
            display.postInvalidate();
            if(audioCapture){int n=nativeAudioTake(core,pcm);if(n>0)audio.offer(pcm,n);}
            queue.postAtTime(this,pacer.advance(SystemClock.uptimeMillis()));
        }
    };
    @Override public void onCreate(Bundle state){
        super.onCreate(state);
        getWindow().getDecorView().setSystemUiVisibility(5894);
        int savedSpeed=getPreferences(MODE_PRIVATE).getInt("preferred_speed",4);
        if(FramePacer.valid(savedSpeed))preferredSpeed=savedSpeed;
        gamepad=new GamepadBindings(this);
        inputManager=(InputManager)getSystemService(INPUT_SERVICE);
        if(inputManager!=null)inputManager.registerInputDeviceListener(this,new Handler(getMainLooper()));
        owner=new HandlerThread("DirectCoreOwner");
        owner.start();
        queue=new Handler(owner.getLooper());
        audio=new DirectAudio();
        display=new Display();
        setContentView(display);
        queue.post(()->{
            try{
                File cart=new File(getFilesDir(),"cartridge.gba");
                File staging=new File(getFilesDir(),"cartridge.new");
                MessageDigest romHash=MessageDigest.getInstance("SHA-256");
                try(InputStream src=getAssets().open("game.gba"); FileOutputStream out=new FileOutputStream(staging)){
                    byte[] b=new byte[32768];
                    long size=0;
                    for(int n;(n=src.read(b))!=-1;){
                        size+=n;
                        if(size>32L*1024*1024)throw new IOException("oversized");
                        romHash.update(b,0,n);
                        out.write(b,0,n);
                    }
                    out.getFD().sync();
                }
                if(!staging.renameTo(cart))throw new IOException("rename");
                core=nativeOpen(cart.getAbsolutePath());
                if(core==0)throw new IOException("native load");
                StringBuilder key=new StringBuilder("cheats-");
                for(byte b:romHash.digest())key.append(Character.forDigit((b>>4)&15,16)).append(Character.forDigit(b&15,16));
                final SharedPreferences prefs=getSharedPreferences(key.toString(),MODE_PRIVATE);
                runOnUiThread(()->cheatPrefs=prefs);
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
        if(drawn)setSoundActive(true);
        queue.post(()->{
            queue.removeCallbacks(tick);
            if(core!=0&&!closed){pacer.reset(SystemClock.uptimeMillis(),activeSpeed); queue.post(tick);}
        });
    }
    @Override public void onPause(){
        setSoundActive(false);
        active=false; input.clear(); queue.removeCallbacks(tick);
        super.onPause();
    }
    @Override public void onDestroy(){
        audio.close();
        closed=true;active=false;input.clear();
        if(inputManager!=null)inputManager.unregisterInputDeviceListener(this);
        queue.post(()->{if(core!=0)nativeClose(core);core=0;owner.quitSafely();});
        super.onDestroy();
    }
    @Override public void onWindowFocusChanged(boolean focused){
        super.onWindowFocusChanged(focused);
        if(!focused){input.clear();if(display!=null)display.invalidate();}
    }
    @Override public void onInputDeviceAdded(int id){}
    @Override public void onInputDeviceChanged(int id){onInputDeviceRemoved(id);}
    @Override public void onInputDeviceRemoved(int id){input.disconnect(id);if(display!=null)display.invalidate();}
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
        int fallback=androidKey(e.getKeyCode());
        int bit=gamepad==null?fallback:gamepad.button(e,fallback);
        int action=e.getAction();
        if(bit==0 || (action!=KeyEvent.ACTION_DOWN && action!=KeyEvent.ACTION_UP))
            return super.dispatchKeyEvent(e);
        input.key(e.getDeviceId(),e.getKeyCode(),action==KeyEvent.ACTION_DOWN&&!e.isCanceled()?bit:0);
        if(display!=null)display.invalidate();
        return true;
    }
    private static float axis(MotionEvent e,int axis){
        InputDevice device=e.getDevice();
        if(device==null)return 0;
        InputDevice.MotionRange range=device.getMotionRange(axis,e.getSource());
        if(range==null)return 0;
        float v=e.getAxisValue(axis);
        return GamepadProfile.axis(v,range.getMin(),range.getMax(),range.getFlat());
    }
    @Override public boolean dispatchGenericMotionEvent(MotionEvent e){
        if(e.isFromSource(InputDevice.SOURCE_JOYSTICK)&& e.getActionMasked()==MotionEvent.ACTION_MOVE){
            input.motion(e.getDeviceId(),axis(e,MotionEvent.AXIS_X),axis(e,MotionEvent.AXIS_Y),
                axis(e,MotionEvent.AXIS_HAT_X),axis(e,MotionEvent.AXIS_HAT_Y));
            if(display!=null)display.invalidate();
            return true;
        }
        return super.dispatchGenericMotionEvent(e);
    }

    private static final String[] CHEAT_FORMATS={"CodeBreaker","GameShark v1/v2","GameShark v1/v2 (raw)",
        "Action Replay v3","Action Replay v3 (raw)","VBA (dirección:valor)"};
    private SharedPreferences cheatPrefs;
    private final boolean[] cheatEnabled=new boolean[16];
    private void showCheats(){
        if(cheatPrefs==null){cheatMessage("Todavía se está abriendo el juego");return;}
        final String[] labels=new String[16];
        for(int i=0;i<labels.length;i++){
            String name=cheatPrefs.getString("name"+i,"");
            labels[i]=name.isEmpty()?"Nuevo grupo "+(i+1):(cheatEnabled[i]?"✓ ":"○ ")+name;
        }
        new AlertDialog.Builder(this).setTitle("Trucos locales")
            .setItems(labels,(dialog,slot)->chooseCheat(slot)).setNegativeButton("Volver",null).show();
    }
    private void chooseCheat(int slot){
        final String name=cheatPrefs.getString("name"+slot,"");
        if(name.isEmpty()){editCheat(slot);return;}
        new AlertDialog.Builder(this).setTitle(name)
            .setItems(new String[]{cheatEnabled[slot]?"Apagar":"Activar","Editar"},(dialog,choice)->{
                if(choice==1){editCheat(slot);return;}
                if(cheatEnabled[slot])applyCheat(slot,0,null,false,()->cheatMessage("Truco apagado"));
                else confirmCheat(slot,cheatPrefs.getInt("format"+slot,0),cheatPrefs.getString("code"+slot,""),name);
            }).setNegativeButton("Volver",null).show();
    }
    private void confirmCheat(int slot,int format,String lines,String title){
        new AlertDialog.Builder(this).setTitle("¿Activar «"+title+"»?")
            .setMessage("Los trucos pueden cambiar tu partida. Desactivarlos no deshace sus efectos.")
            .setNegativeButton("Dejar apagado",null)
            .setPositiveButton("Activar",(ask,which)->applyCheat(slot,format,lines,true,()->cheatMessage("Truco activo")))
            .show();
    }
    private void cheatMessage(String s){Toast.makeText(this,s,Toast.LENGTH_LONG).show();}
    private void applyCheat(int slot,int format,String codes,boolean enable,Runnable success){
        queue.post(()->{
            final int r=closed||core==0?-1:nativeCheat(core,slot,format,codes,enable);
            runOnUiThread(()->{
                if(isFinishing()||isDestroyed())return;
                if(r==0){cheatEnabled[slot]=enable;success.run();}
                else cheatMessage(r==-2?"No se permiten trucos durante Link":
                    "Código inválido o no admitido. Solo se admiten trucos acotados en RAM.");
            });
        });
    }
    private void editCheat(int slot){
        final EditText name=new EditText(this);
        name.setSingleLine(true);
        name.setFilters(new InputFilter[]{new InputFilter.LengthFilter(60)});
        name.setHint("Nombre del truco");
        name.setText(cheatPrefs.getString("name"+slot,""));
        final Spinner format=new Spinner(this);
        format.setAdapter(new ArrayAdapter<>(this,android.R.layout.simple_spinner_dropdown_item,CHEAT_FORMATS));
        format.setSelection(cheatPrefs.getInt("format"+slot,0));
        final EditText codes=new EditText(this);
        codes.setHint("Un código por línea");
        codes.setMinLines(3);
        codes.setFilters(new InputFilter[]{new InputFilter.LengthFilter(8192)});
        codes.setText(cheatPrefs.getString("code"+slot,""));
        LinearLayout panel=new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.addView(name);panel.addView(format);panel.addView(codes);
        ScrollView scroll=new ScrollView(this);
        scroll.addView(panel);
        final AlertDialog dialog=new AlertDialog.Builder(this).setTitle("Grupo "+(slot+1)).setView(scroll)
            .setNegativeButton("Cancelar",null).setNeutralButton("Quitar",null).setPositiveButton("Guardar",null).create();
        dialog.setOnShowListener(d->{
            Button save=dialog.getButton(AlertDialog.BUTTON_POSITIVE);
            save.setOnClickListener(v->{
                final int f=format.getSelectedItemPosition();
                final String title=name.getText().toString().trim();
                if(title.isEmpty()){name.setError("Escribe un nombre");return;}
                final String normalized=CheatInput.normalize(f,codes.getText().toString());
                if(normalized==null){codes.setError("Revisa la longitud y el formato de cada línea");return;}
                // Saving is explicitly separate from activating. Editing stops the old group.
                save.setEnabled(false);
                applyCheat(slot,f,normalized,false,()->{
                    cheatPrefs.edit().putString("name"+slot,title).putInt("format"+slot,f)
                        .putString("code"+slot,normalized).apply();
                    dialog.dismiss();
                    confirmCheat(slot,f,normalized,title);
                });
                // Release the button even if native validation refuses the group.
                save.postDelayed(()->save.setEnabled(true),500);
            });
            dialog.getButton(AlertDialog.BUTTON_NEUTRAL).setOnClickListener(v->{
                if(cheatEnabled[slot]){
                    applyCheat(slot,0,null,false,()->{dialog.dismiss();cheatMessage("Truco apagado");});
                }else new AlertDialog.Builder(this).setTitle("¿Borrar el grupo?")
                    .setNegativeButton("Cancelar",null).setPositiveButton("Borrar",(ask,which)->{
                        cheatPrefs.edit().remove("name"+slot).remove("format"+slot).remove("code"+slot).apply();
                        dialog.dismiss();
                    }).show();
            });
            dialog.getButton(AlertDialog.BUTTON_NEUTRAL).setText(cheatEnabled[slot]?"Apagar":"Borrar");
        });
        dialog.show();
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

    private void showSaveMenu(){
        input.cancelTouch();
        final String credits=readCoverCredits();
        final String[] items=new String[credits==null?18:19];
        items[0]="Guardar rápido";
        items[1]="Cargar rápido";
        items[2]="Cargar autoguardado";
        for(int i=0;i<5;i++){
            items[3+i*2]="Guardar en ranura "+(i+1);
            items[4+i*2]="Cargar ranura "+(i+1);
        }
        items[13]=showSound?"Silenciar audio":"Activar audio";
        items[14]=activeSpeed==FramePacer.NORMAL?"Activar velocidad alternativa":"Volver a 1×";
        items[15]="Elegir velocidad alternativa";
        items[16]="Configurar mando";
        items[17]="Trucos del juego";
        if(credits!=null)items[18]="Créditos de la portada";
        new AlertDialog.Builder(this).setTitle("Partidas").setItems(items,(dialog,which)->{
            if(which==18){
                new AlertDialog.Builder(this).setTitle("Créditos de la portada").setMessage(credits)
                    .setPositiveButton("Cerrar",null).show();
                return;
            }
            if(which==17){showCheats();return;}
            if(which==16&&gamepad!=null){gamepad.show(()->{input.clear();display.invalidate();});return;}
            if(which==14){toggleSpeed();return;}
            if(which==15){selectSpeed();return;}
            if(which==13){showSound=!showSound;setSoundActive(active);return;}
            final int slot=which<2?-1:which==2?0:(which-3)/2+1;
            final boolean load=which==1||which==2||(which>=3&&((which-3)&1)==1);
            queue.post(()->{
                final int result=core==0?3:load?nativeLoad(core,slot):nativeSave(core,slot);
                runOnUiThread(()->{
                    if(isFinishing()||isDestroyed())return;
                    String message=result==0?(load?"Partida cargada":"Partida guardada"):
                        result==1?"Ranura vacía":result==4?"El estado pertenece a otro cartucho":"No se pudo completar la operación";
                    Toast.makeText(this,message,Toast.LENGTH_SHORT).show();
                });
            });
        }).setNegativeButton("Volver",null).show();
    }
    private final class Display extends View {
        private final Paint paint=new Paint();
        private final int[] dirs={UP,DOWN,LEFT,RIGHT};
        private final String[] arrows={"↑","↓","←","→"};
        private final Rect gameRect=new Rect();
        private boolean canvasReported;
        private PadLayout layout=new PadLayout(0,0);
        private final HashMap<Integer,Integer> pointers=new HashMap<>();
        @Override protected void onSizeChanged(int w,int h,int ow,int oh){
            layout=new PadLayout(w,h);
            input.cancelTouch();
        }
        Display(){super(DirectActivity.this);paint.setFilterBitmap(false);}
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
            int held=input.held();
            paint.setTextAlign(Paint.Align.CENTER);
            float base=Math.min(getWidth(),getHeight());
            for(int i=0;i<layout.count();i++){
                float cx=layout.x(i),cy=layout.y(i),rx=layout.rx(i),ry=layout.ry(i);
                paint.setColor((held&layout.button(i))!=0?0xef1d677c:0xa0303030);
                if(layout.round(i))c.drawCircle(cx,cy,rx,paint);
                else c.drawRoundRect(cx-rx,cy-ry,cx+rx,cy+ry,ry*.35f,ry*.35f,paint);
                paint.setColor(Color.WHITE);
                paint.setTextSize(base*(layout.round(i)?.067f:.043f));
                c.drawText(layout.label(i),cx,cy-(paint.ascent()+paint.descent())/2,paint);
            }
            float pX=layout.padX(),pY=layout.padY(),r=layout.padRadius();
            paint.setColor(0xb0303030);
            c.drawCircle(pX,pY,r,paint);
            paint.setTextSize(base*.066f);
            for(int i=0;i<dirs.length;i++){
                float dx=(i==2?-.55f:i==3?.55f:0)*r;
                float dy=(i==0?-.55f:i==1?.55f:0)*r;
                paint.setColor((held&dirs[i])!=0?0xff78e6ff:Color.WHITE);
                c.drawText(arrows[i],pX+dx,pY+dy-(paint.ascent()+paint.descent())/2,paint);
            }
            float saveW=base*.28f,saveH=base*.09f;
            saveMenuHit.set(getWidth()*.5f-saveW*.5f,base*.018f,getWidth()*.5f+saveW*.5f,base*.018f+saveH);
            paint.setColor(0xd0282835);
            c.drawRoundRect(saveMenuHit,base*.018f,base*.018f,paint);
            paint.setColor(Color.WHITE);
            paint.setTextSize(base*.043f);
            c.drawText("PARTIDAS",saveMenuHit.centerX(),saveMenuHit.centerY()-(paint.ascent()+paint.descent())/2,paint);
            paint.setTextAlign(Paint.Align.LEFT);
            if(fresh && !canvasReported){canvasReported=true;drawn=true;Log.i(TAG,"First mGBA bitmap drawn on Android Canvas");setSoundActive(active);}
        }
        @Override public boolean onTouchEvent(MotionEvent e){
            int action=e.getActionMasked();
            if(action==MotionEvent.ACTION_CANCEL){
                input.cancelTouch();invalidate();return true;
            }
            if(action==MotionEvent.ACTION_DOWN && saveMenuHit.contains(e.getX(),e.getY())){
                performClick();showSaveMenu();return true;
            }
            pointers.clear();
            for(int i=0;i<e.getPointerCount();i++){
                if(i==e.getActionIndex()&&(action==MotionEvent.ACTION_UP||action==MotionEvent.ACTION_POINTER_UP))continue;
                int bit=layout.buttonAt(e.getX(i),e.getY(i));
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
