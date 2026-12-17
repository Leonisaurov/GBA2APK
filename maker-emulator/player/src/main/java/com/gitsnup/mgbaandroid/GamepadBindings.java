package com.gitsnup.mgbaandroid;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.Dialog;
import android.hardware.input.InputManager;
import android.os.Build;
import android.os.SystemClock;
import android.content.DialogInterface;
import java.util.ArrayList;
import java.util.List;
import android.content.SharedPreferences;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.widget.Toast;

import static com.gitsnup.mgbaandroid.InputState.*;

/** Local HID profiles. Android supplies controller events regardless of USB or Bluetooth transport. */
final class GamepadBindings {
    private final Activity activity;
    private final SharedPreferences prefs;
    private final InputManager manager;
    private final PadRegistry registry=new PadRegistry();
    private Dialog list,editor;
    private PadRegistry.Pad editing;
    private Runnable clear;
    private boolean foreground;

    GamepadBindings(Activity activity,InputManager manager) {
        this.activity=activity;this.manager=manager;
        prefs=activity.getSharedPreferences("gamepad-buttons-v1",Activity.MODE_PRIVATE);
    }
    private static final int[] DIGITAL_PAD_BUTTONS={
        KeyEvent.KEYCODE_BUTTON_A,KeyEvent.KEYCODE_BUTTON_B,KeyEvent.KEYCODE_BUTTON_X,
        KeyEvent.KEYCODE_BUTTON_Y,KeyEvent.KEYCODE_BUTTON_L1,KeyEvent.KEYCODE_BUTTON_R1,
        KeyEvent.KEYCODE_BUTTON_START,KeyEvent.KEYCODE_BUTTON_SELECT,
        KeyEvent.KEYCODE_BUTTON_L2,KeyEvent.KEYCODE_BUTTON_R2,
        KeyEvent.KEYCODE_BUTTON_C,KeyEvent.KEYCODE_BUTTON_Z,
        KeyEvent.KEYCODE_BUTTON_THUMBL,KeyEvent.KEYCODE_BUTTON_THUMBR,
        // Generic HID buttons are explicit controller keys too, but do not
        // imply any default GBA layout. Users can remap them in the editor.
        KeyEvent.KEYCODE_BUTTON_1,KeyEvent.KEYCODE_BUTTON_2,KeyEvent.KEYCODE_BUTTON_3,KeyEvent.KEYCODE_BUTTON_4,
        KeyEvent.KEYCODE_BUTTON_5,KeyEvent.KEYCODE_BUTTON_6,KeyEvent.KEYCODE_BUTTON_7,KeyEvent.KEYCODE_BUTTON_8,
        KeyEvent.KEYCODE_BUTTON_9,KeyEvent.KEYCODE_BUTTON_10,KeyEvent.KEYCODE_BUTTON_11,KeyEvent.KEYCODE_BUTTON_12,
        KeyEvent.KEYCODE_BUTTON_13,KeyEvent.KEYCODE_BUTTON_14,KeyEvent.KEYCODE_BUTTON_15,KeyEvent.KEYCODE_BUTTON_16
    };
    static boolean isPad(InputDevice device) {
        if(device==null)return false;
        if(device.supportsSource(InputDevice.SOURCE_GAMEPAD)||device.supportsSource(InputDevice.SOURCE_JOYSTICK))
            return true;
        // Some digital adapters are exposed as D-pad without the gamepad
        // source bit. Do not treat plain arrows/center as a physical pad.
        return GamepadProfile.directionalPad(device.supportsSource(InputDevice.SOURCE_DPAD)
            && !device.isVirtual() && !device.supportsSource(InputDevice.SOURCE_HDMI),
            DIGITAL_PAD_BUTTONS.length,()->device.hasKeys(DIGITAL_PAD_BUTTONS));
    }
    static boolean eligible(KeyEvent e) {
        int key=e.getKeyCode();
        // Do not intercept Android's Home/Back, volume, or media controls for remapping.
        boolean controllerSource=e.isFromSource(InputDevice.SOURCE_GAMEPAD)||
            e.isFromSource(InputDevice.SOURCE_JOYSTICK)||e.isFromSource(InputDevice.SOURCE_DPAD);
        return GamepadProfile.remappableKey(isPad(e.getDevice()),controllerSource,
            KeyEvent.isGamepadButton(key),key>=KeyEvent.KEYCODE_DPAD_UP&&key<=KeyEvent.KEYCODE_DPAD_CENTER);
    }
    private static boolean enabled(InputDevice device){
        return device!=null&&(Build.VERSION.SDK_INT<27||device.isEnabled());
    }
    static boolean keyDeviceEnabled(InputDevice device){
        // Preserve source-only button reports when metadata is temporarily absent.
        return device==null||enabled(device);
    }
    /** Common admission for selectable Android HID devices, including rumble output. */
    static boolean visible(InputDevice d){
        return isPad(d)&&!d.isVirtual()&&enabled(d)
            &&d.getDescriptor()!=null&&!d.getDescriptor().isEmpty();
    }
    void resume(){foreground=true;refresh(-1);}
    void pause(){
        foreground=false;
        registry.refresh(java.util.Collections.emptyList(),-1);
        if(list!=null)list.dismiss();
        closeEditor();
        list=null;clear=null;
    }
    void refresh(int changedId){
        if(!foreground)return;
        List<PadRegistry.Pad> pads=new ArrayList<>();
        if(manager!=null)for(int id:manager.getInputDeviceIds()){
            InputDevice d=manager.getInputDevice(id);
            if(visible(d))pads.add(new PadRegistry.Pad(id,d.getDescriptor(),d.getName()));
        }
        if(!registry.refresh(pads,changedId))return;
        if(editing!=null&&!live(editing)){
            boolean wasOpen=editor!=null&&editor.isShowing();
            closeEditor();
            if(wasOpen&&clear!=null)drawList();
        }else if(list!=null&&list.isShowing())drawList();
    }
    void used(InputDevice d){
        if(!foreground||!visible(d)||manager==null)return;
        // The queued event can predate Android's current device record.
        // Verify the current record even if the old chooser row still exists.
        InputDevice live=manager.getInputDevice(d.getId());
        PadRegistry.Pad reported=new PadRegistry.Pad(d.getId(),d.getDescriptor(),d.getName());
        if(!ownsEvent(reported,live,d.getId()))return;
        boolean changed=registry.note(d.getId(),d.getDescriptor(),d.getName(),()->refresh(-1));
        if(changed&&list!=null&&list.isShowing())drawList();
    }
    String summary(){
        int size=registry.snapshot().size();
        return size==0?"Ningún mando detectado":size==1?"1 mando conectado":size+" mandos conectados";
    }
    private boolean live(PadRegistry.Pad pad){
        if(!foreground||!registry.editable(pad)||manager==null)return false;
        InputDevice d=manager.getInputDevice(pad.id);
        // The manager's current record can change before its listener runs.
        // Keep the saved profile, but do not authorize the stale picker row.
        if(!visible(d)||!pad.matchesCurrent(d.getDescriptor(),d.getName()))return false;
        for(int other:manager.getInputDeviceIds())if(other!=pad.id){
            InputDevice second=manager.getInputDevice(other);
            if(visible(second)&&pad.descriptor.equals(second.getDescriptor()))return false;
        }
        return true;
    }
    private void closeEditor(){
        if(editor!=null)editor.dismiss();
        editor=null;editing=null;
    }
    private void track(PadRegistry.Pad pad,Dialog window){
        editor=window;editing=window==null?null:pad;
        if(window!=null)window.setOnDismissListener(ignored->{
            if(editor==window){editor=null;editing=null;}
        });
    }
    int button(KeyEvent e,int fallback) {
        InputDevice device=e.getDevice();
        if(!eligible(e))return fallback;
        return mapped(device,e.getKeyCode(),fallback);
    }
    int mapped(InputDevice device,int key,int fallback){
        if(!visible(device))return fallback;
        String binding=GamepadProfile.bindingKey(device.getDescriptor(),key);
        // A bad saved type affects one binding, not every subsequent input.
        return GamepadProfile.storedBinding(()->prefs.getInt(binding,0),fallback);
    }
    void show(Runnable clear) {
        if(!foreground)return;
        this.clear=clear;
        refresh(-1);
        drawList();
    }
    private void drawList(){
        if(list!=null)list.dismiss();
        List<PadRegistry.Pad> pads=registry.snapshot();
        List<CompactPlayerDialog.Action> rows=new ArrayList<>();
        if(pads.isEmpty())rows.add(new CompactPlayerDialog.Action("Ningún mando detectado",
            "Empareja un mando Bluetooth en Android o conecta uno por USB. Aparecerá aquí al reconocerlo Android.",
            false,null));
        for(PadRegistry.Pad pad:pads){
            int identical=0,position=0;
            for(PadRegistry.Pad other:pads){
                if(pad.name.equals(other.name)){identical++;if(other.id<=pad.id)position++;}
            }
            String name=identical>1?pad.name+" · "+position:pad.name;
            String status=registry.used(pad)?"Último usado":"Conectado";
            boolean editable=registry.editable(pad);
            rows.add(new CompactPlayerDialog.Action(name,status+(editable?" · Configurar botones":
                " · Desconecta el otro mando del mismo perfil para editar"),editable,
                ()->{if(live(pad))select(pad,name);else{refresh(-1);drawList();}}));
        }
        list=new CompactPlayerDialog(activity,"Mando físico").showSections(new CompactPlayerDialog.Section(
            "Reconocidos por Android",rows.toArray(new CompactPlayerDialog.Action[0])));
    }
    private static String physicalKeyLabel(int key){
        switch(key){
            case KeyEvent.KEYCODE_DPAD_UP:return "Cruceta ↑";
            case KeyEvent.KEYCODE_DPAD_DOWN:return "Cruceta ↓";
            case KeyEvent.KEYCODE_DPAD_LEFT:return "Cruceta ←";
            case KeyEvent.KEYCODE_DPAD_RIGHT:return "Cruceta →";
            case KeyEvent.KEYCODE_DPAD_CENTER:return "Centro de cruceta";
            default:
                if(!KeyEvent.isGamepadButton(key))return null;
                String name=KeyEvent.keyCodeToString(key);
                return name.startsWith("KEYCODE_BUTTON_")?"Mando "+name.substring(15).replace('_',' '):name;
        }
    }
    private void select(PadRegistry.Pad pad,String label) {
        if(!live(pad)){drawList();return;}
        java.util.Map<String,?> stored=prefs.getAll();
        CompactPlayerDialog.Action[] buttons=new CompactPlayerDialog.Action[6];
        CompactPlayerDialog.Action[] directions=new CompactPlayerDialog.Action[GamepadProfile.LABELS.length-buttons.length];
        for(int i=0;i<GamepadProfile.LABELS.length;i++){
            final int pos=i;
            String detail=GamepadProfile.bindingDescription(stored,pad.descriptor,
                GamepadProfile.TARGETS[pos],GamepadBindings::physicalKeyLabel);
            CompactPlayerDialog.Action row=new CompactPlayerDialog.Action(GamepadProfile.LABELS[pos],detail,true,
                ()->capture(pad,label,pos));
            if(i<buttons.length)buttons[i]=row;else directions[i-buttons.length]=row;
        }
        track(pad,new CompactPlayerDialog(activity,label).showSections(
            new CompactPlayerDialog.Section("Botones",buttons),
            new CompactPlayerDialog.Section("Cruceta",directions),
            new CompactPlayerDialog.Section("Restablecer",
                new CompactPlayerDialog.Action("Restaurar asignación original","",true,()->{
                    if(!live(pad)){closeEditor();drawList();return;}
                    track(pad,new AlertDialog.Builder(activity).setTitle("Restaurar asignación original")
                        .setMessage("Se borrarán las asignaciones de este perfil. Si Android reconoce otro mando con el mismo perfil, también usará la asignación original.")
                        .setPositiveButton("Restaurar",(dialog,which)->{
                            if(editor!=dialog||!live(pad))return;
                            SharedPreferences.Editor edit=prefs.edit();
                            String prefix=GamepadProfile.bindingPrefix(pad.descriptor);
                            for(String k:prefs.getAll().keySet())if(k.startsWith(prefix))edit.remove(k);
                            edit.apply();clear.run();
                            Toast.makeText(activity,"Asignación original restaurada",Toast.LENGTH_SHORT).show();
                        }).setNegativeButton("Cancelar",null).show());
                }))));
    }
    static boolean controllerMotion(MotionEvent event){
        // A composite device can also report pointer/keyboard activity.
        // In particular a cancellation on that route must not drain its pad.
        if(GamepadProfile.joystickMotionSource(event.getSource(),InputDevice.SOURCE_JOYSTICK,
                InputDevice.SOURCE_GAMEPAD|InputDevice.SOURCE_DPAD))return true;
        return calibratedButtonMotion(event.getDevice(),event.getSource());
    }
    static boolean calibratedButtonMotion(InputDevice device,int source){
        if(!GamepadProfile.buttonSourceCarriesMotion(source,InputDevice.SOURCE_GAMEPAD,
                InputDevice.SOURCE_DPAD,true))return false;
        // A standalone D-pad report must belong to a visible physical pad;
        // TV remotes, virtual devices and keyboard/pointer composites do not qualify.
        boolean recognized=source==InputDevice.SOURCE_DPAD
            ?visible(device)&&!device.supportsSource(InputDevice.SOURCE_HDMI)
            :enabled(device)&&isPad(device);
        if(!recognized)return false;
        // Button-source MOVE is only real gamepad motion when Android
        // advertises a supported, usable axis for that exact source.
        for(InputDevice.MotionRange range:device.getMotionRanges()){
            if(range.getSource()!=source)continue;
            switch(range.getAxis()){
                case MotionEvent.AXIS_X: case MotionEvent.AXIS_Y:
                case MotionEvent.AXIS_HAT_X: case MotionEvent.AXIS_HAT_Y:
                    if(GamepadProfile.directionalRangeUsable(range.getMin(),range.getMax(),range.getFlat()))return true;
                    break;
                case MotionEvent.AXIS_LTRIGGER: case MotionEvent.AXIS_RTRIGGER:
                case MotionEvent.AXIS_BRAKE: case MotionEvent.AXIS_GAS:
                    if(GamepadProfile.triggerRangeUsable(range.getMin(),range.getMax(),range.getFlat()))return true;
                    break;
            }
        }
        return false;
    }
    static InputDevice.MotionRange motionRange(InputDevice device,int axis,int source){
        // A queued report can arrive before the device-change callback.
        if(!enabled(device))return null;
        return GamepadProfile.directionalSourceRange(source,InputDevice.SOURCE_JOYSTICK,
            InputDevice.SOURCE_GAMEPAD|InputDevice.SOURCE_DPAD,candidate->device.getMotionRange(axis,candidate),
            range->GamepadProfile.directionalRangeUsable(range.getMin(),range.getMax(),range.getFlat()));
    }
    static InputDevice.MotionRange triggerRange(InputDevice device,int source,boolean left){
        if(!enabled(device))return null;
        // At each source, validate primary and alias before falling back
        // to a different source's calibration.
        return GamepadProfile.motionSourceRange(source,InputDevice.SOURCE_JOYSTICK,
            InputDevice.SOURCE_GAMEPAD|InputDevice.SOURCE_DPAD,candidate->GamepadProfile.preferTriggerRange(
                device.getMotionRange(left?MotionEvent.AXIS_LTRIGGER:MotionEvent.AXIS_RTRIGGER,candidate),
                device.getMotionRange(left?MotionEvent.AXIS_BRAKE:MotionEvent.AXIS_GAS,candidate),
                range->GamepadProfile.triggerRangeUsable(range.getMin(),range.getMax(),range.getFlat())));
    }
    private static boolean ownsEvent(PadRegistry.Pad pad,InputDevice device,int id){
        return visible(device)&&device.getId()==id&&pad.ownsEvent(id,device.getDescriptor(),device.getName());
    }
    private static float triggerSample(MotionEvent e,InputDevice.MotionRange range,int sample,int history){
        if(range==null)return Float.NaN; // triggerRange already validates metadata.
        float value=sample<history?e.getHistoricalAxisValue(range.getAxis(),sample):e.getAxisValue(range.getAxis());
        return Float.isFinite(value)?GamepadProfile.trigger(value,range.getMin(),range.getMax(),range.getFlat()):Float.NaN;
    }
    private boolean captureReady(Dialog dialog,PadRegistry.Pad pad){
        android.view.Window window=dialog.getWindow();
        return editor==dialog&&dialog.isShowing()&&live(pad)
            &&window!=null&&window.getDecorView().hasWindowFocus();
    }
    private void returnFromCapture(Dialog chooser,PadRegistry.Pad pad,String label){
        if(editor!=chooser)return;
        chooser.dismiss();
        if(!foreground||clear==null)return;
        if(live(pad))select(pad,label);
        else{refresh(-1);drawList();}
    }
    private void finishCapture(Dialog chooser,PadRegistry.Pad pad,String label,int pos,int key){
        if(!captureReady(chooser,pad))return;
        prefs.edit().putInt(GamepadProfile.bindingKey(pad.descriptor,key),GamepadProfile.TARGETS[pos]).apply();
        clear.run();returnFromCapture(chooser,pad,label);
        Toast.makeText(activity,"Botón asignado",Toast.LENGTH_SHORT).show();
    }
    private void capture(PadRegistry.Pad pad,String label,int pos) {
        if(!live(pad)){closeEditor();drawList();return;}
        long opening=SystemClock.uptimeMillis();
        GamepadCapture.Mixed gesture=new GamepadCapture.Mixed(opening,
            KeyEvent.KEYCODE_BUTTON_L2,KeyEvent.KEYCODE_BUTTON_R2);
        AlertDialog chooser=new AlertDialog(activity){
            @Override public boolean dispatchGenericMotionEvent(MotionEvent e){
                if(!controllerMotion(e)||
                   !ownsEvent(pad,e.getDevice(),e.getDeviceId()))
                    return super.dispatchGenericMotionEvent(e);
                if(!captureReady(this,pad))return super.dispatchGenericMotionEvent(e);
                int action=e.getActionMasked();
                if(action!=MotionEvent.ACTION_CANCEL&&action!=MotionEvent.ACTION_MOVE)
                    return super.dispatchGenericMotionEvent(e);
                InputDevice.MotionRange left=triggerRange(e.getDevice(),e.getSource(),true);
                InputDevice.MotionRange right=triggerRange(e.getDevice(),e.getSource(),false);
                if(action==MotionEvent.ACTION_CANCEL){
                    int axes=(left==null?0:GamepadCapture.Trigger.LEFT)
                        |(right==null?0:GamepadCapture.Trigger.RIGHT);
                    gesture.cancelMotion(e.getEventTime(),axes);
                    return true;
                }
                int history=e.getHistorySize();
                for(int i=0;i<=history;i++){
                    int key=gesture.sample(i<history?e.getHistoricalEventTime(i):e.getEventTime(),
                        triggerSample(e,left,i,history),triggerSample(e,right,i,history));
                    if(key>=0){
                        finishCapture(this,pad,label,pos,key);
                        break;
                    }
                }
                return true;
            }
        };
        chooser.setTitle("Asignar "+GamepadProfile.LABELS[pos]);
        chooser.setMessage("Pulsa y suelta un solo botón o gatillo del mando seleccionado. El stick sigue moviendo la cruceta.");
        chooser.setButton(DialogInterface.BUTTON_NEGATIVE,"Cancelar",(dialog,which)->returnFromCapture(chooser,pad,label));
        // Explicit cancel, Back and tapping outside all leave capture
        // without changing the profile. A programmatic dismiss (unplug,
        // pause or a newer editor) never invokes this user action.
        chooser.setCanceledOnTouchOutside(true);
        chooser.setOnCancelListener(dialog->returnFromCapture(chooser,pad,label));
        chooser.setOnKeyListener((dialog,key,e)->{
            if(!captureReady(chooser,pad)){gesture.reset(SystemClock.uptimeMillis());return false;}
            if(!eligible(e)||!ownsEvent(pad,e.getDevice(),e.getDeviceId()))return false;
            if(e.getAction()==KeyEvent.ACTION_DOWN)gesture.down(key,e.getDownTime(),e.getEventTime(),e.getRepeatCount(),e.isCanceled());
            if(e.getAction()==KeyEvent.ACTION_UP){
                int accepted=gesture.up(key,e.getDownTime(),e.getEventTime(),e.isCanceled());
                if(accepted>=0)finishCapture(chooser,pad,label,pos,accepted);
            }
            return true;
        });
        track(pad,chooser);
        chooser.show();
        if(chooser.getWindow()!=null)chooser.getWindow().getDecorView().getViewTreeObserver()
            .addOnWindowFocusChangeListener(focused->{
                long boundary=SystemClock.uptimeMillis();
                gesture.reset(boundary);
            });
    }
}
