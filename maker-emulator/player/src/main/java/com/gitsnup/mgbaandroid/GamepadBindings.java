package com.gitsnup.mgbaandroid;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.SharedPreferences;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.widget.Toast;

import static com.gitsnup.mgbaandroid.InputState.*;

/** Local HID profiles. Android supplies controller events regardless of USB or Bluetooth transport. */
final class GamepadBindings {
    private final Activity activity;
    private final SharedPreferences prefs;

    GamepadBindings(Activity activity) {
        this.activity=activity;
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
    private static String entry(InputDevice device,int code) {
        return device.getDescriptor()+"/"+code;
    }
    int button(KeyEvent e,int fallback) {
        if(!eligible(e))return fallback;
        return GamepadProfile.mapped(prefs.getInt(entry(e.getDevice(),e.getKeyCode()),0),fallback);
    }
    void show(Runnable clear) {
        java.util.ArrayList<InputDevice> devices=new java.util.ArrayList<>();
        for(int id:InputDevice.getDeviceIds()){
            InputDevice d=InputDevice.getDevice(id);
            if(isPad(d)&&!d.isVirtual())devices.add(d);
        }
        if(devices.isEmpty()){
            new AlertDialog.Builder(activity).setTitle("Mandos").setMessage(
                "Conecta un mando Bluetooth o USB reconocido por Android y vuelve a abrir este menú.")
                .setPositiveButton("Entendido",null).show();
            return;
        }
        String[] names=new String[devices.size()];
        for(int i=0;i<names.length;i++)names[i]=devices.get(i).getName();
        new AlertDialog.Builder(activity).setTitle("Configurar mando").setItems(names,
            (dialog,pos)->select(devices.get(pos),clear)).setNegativeButton("Volver",null).show();
    }
    private void select(InputDevice pad,Runnable clear) {
        new AlertDialog.Builder(activity).setTitle(pad.getName()).setItems(GamepadProfile.LABELS,
            (dialog,pos)->capture(pad,pos,clear)).setNegativeButton("Volver",null)
            .setNeutralButton("Restaurar", (dialog,which)->{
                SharedPreferences.Editor edit=prefs.edit();
                String prefix=pad.getDescriptor()+"/";
                for(String k:prefs.getAll().keySet())if(k.startsWith(prefix))edit.remove(k);
                edit.apply(); clear.run();
                Toast.makeText(activity,"Asignación original restaurada",Toast.LENGTH_SHORT).show();
            }).show();
    }
    private void capture(InputDevice pad,int pos,Runnable clear) {
        AlertDialog chooser=new AlertDialog.Builder(activity).setTitle("Asignar "+GamepadProfile.LABELS[pos])
            .setMessage("Pulsa y suelta un botón del mando seleccionado. El stick analógico sigue moviendo la cruceta.")
            .setNegativeButton("Cancelar",null).create();
        final int[] pressed={KeyEvent.KEYCODE_UNKNOWN};
        chooser.setOnKeyListener((dialog,key,e)->{
            if(!eligible(e)||pad.getId()!=e.getDeviceId()||
               !pad.getDescriptor().equals(e.getDevice().getDescriptor()))return false;
            if(e.getAction()==KeyEvent.ACTION_DOWN&&e.getRepeatCount()==0)
                pressed[0]=key;
            if(e.getAction()==KeyEvent.ACTION_UP&&pressed[0]==key&&!e.isCanceled()){
                prefs.edit().putInt(entry(pad,key),GamepadProfile.TARGETS[pos]).apply();
                clear.run(); chooser.dismiss();
                Toast.makeText(activity,"Botón asignado",Toast.LENGTH_SHORT).show();
            }
            return true;
        });
        chooser.show();
    }
}
