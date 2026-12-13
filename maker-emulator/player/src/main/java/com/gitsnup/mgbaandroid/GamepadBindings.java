package com.gitsnup.mgbaandroid;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.Dialog;
import android.hardware.input.InputManager;
import android.os.Build;
import java.util.ArrayList;
import java.util.List;
import android.content.SharedPreferences;
import android.view.InputDevice;
import android.view.KeyEvent;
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
    static boolean isPad(InputDevice device) {
        return device!=null&&(device.supportsSource(InputDevice.SOURCE_GAMEPAD)||
            device.supportsSource(InputDevice.SOURCE_JOYSTICK));
    }
    static boolean eligible(KeyEvent e) {
        int key=e.getKeyCode();
        // Do not intercept Android's Home/Back, volume, or media controls for remapping.
        return isPad(e.getDevice())&&(KeyEvent.isGamepadButton(key)||
            (key>=KeyEvent.KEYCODE_DPAD_UP&&key<=KeyEvent.KEYCODE_DPAD_CENTER));
    }
    private static boolean visible(InputDevice d){
        return isPad(d)&&!d.isVirtual()&&(Build.VERSION.SDK_INT<27||d.isEnabled())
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
        if(foreground&&visible(d)&&registry.note(d.getId(),d.getDescriptor())&&list!=null&&list.isShowing())drawList();
    }
    String summary(){
        int size=registry.snapshot().size();
        return size==0?"Ningún mando detectado":size==1?"1 mando conectado":size+" mandos conectados";
    }
    private boolean live(PadRegistry.Pad pad){
        if(!foreground||!registry.editable(pad)||manager==null)return false;
        InputDevice d=manager.getInputDevice(pad.id);
        if(!visible(d)||!pad.descriptor.equals(d.getDescriptor()))return false;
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
        if(!eligible(e)||!visible(device))return fallback;
        return GamepadProfile.mapped(prefs.getInt(GamepadProfile.bindingKey(device.getDescriptor(),e.getKeyCode()),0),fallback);
    }
    boolean defaultShoulder(InputDevice device,int digitalTrigger,int defaultBit){
        // A device may report both the analog axis and digital L2/R2. If the
        // user remapped that button, do not also inject its old assignment.
        return !visible(device)||GamepadProfile.mapped(
            prefs.getInt(GamepadProfile.bindingKey(device.getDescriptor(),digitalTrigger),0),defaultBit)==defaultBit;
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
    private void select(PadRegistry.Pad pad,String label) {
        if(!live(pad)){drawList();return;}
        CompactPlayerDialog.Action[] buttons=new CompactPlayerDialog.Action[6];
        CompactPlayerDialog.Action[] directions=new CompactPlayerDialog.Action[GamepadProfile.LABELS.length-buttons.length];
        for(int i=0;i<GamepadProfile.LABELS.length;i++){
            final int pos=i;
            CompactPlayerDialog.Action row=new CompactPlayerDialog.Action(GamepadProfile.LABELS[pos],"",true,
                ()->capture(pad,pos));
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
    private void capture(PadRegistry.Pad pad,int pos) {
        if(!live(pad)){closeEditor();drawList();return;}
        AlertDialog chooser=new AlertDialog.Builder(activity).setTitle("Asignar "+GamepadProfile.LABELS[pos])
            .setMessage("Pulsa y suelta un botón del mando seleccionado. El stick analógico sigue moviendo la cruceta.")
            .setNegativeButton("Cancelar",null).create();
        GamepadCapture press=new GamepadCapture();
        chooser.setOnKeyListener((dialog,key,e)->{
            if(editor!=dialog||!chooser.isShowing()||!live(pad))return false;
            android.view.Window window=chooser.getWindow();
            if(window==null||!window.getDecorView().hasWindowFocus()){press.clear();return false;}
            InputDevice device=e.getDevice();
            if(!eligible(e)||device==null||pad.id!=e.getDeviceId()||
               !pad.descriptor.equals(device.getDescriptor()))return false;
            if(e.getAction()==KeyEvent.ACTION_DOWN)press.down(key,e.getDownTime(),e.getRepeatCount(),e.isCanceled());
            if(e.getAction()==KeyEvent.ACTION_UP&&press.up(key,e.getDownTime(),e.isCanceled())){
                prefs.edit().putInt(GamepadProfile.bindingKey(pad.descriptor,key),GamepadProfile.TARGETS[pos]).apply();
                clear.run(); chooser.dismiss();
                Toast.makeText(activity,"Botón asignado",Toast.LENGTH_SHORT).show();
            }
            return true;
        });
        track(pad,chooser);
        chooser.show();
        if(chooser.getWindow()!=null)chooser.getWindow().getDecorView().getViewTreeObserver()
            .addOnWindowFocusChangeListener(focused->{if(!focused)press.clear();});
    }
}
