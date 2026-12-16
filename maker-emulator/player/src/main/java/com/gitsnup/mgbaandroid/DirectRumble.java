package com.gitsnup.mgbaandroid;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.os.Build;
import android.os.Handler;
import android.os.SystemClock;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.view.InputDevice;
import android.widget.Toast;
import java.util.ArrayList;
import java.util.function.LongSupplier;

/** Opt-in output for cartridges that use the original GBA rumble motor. */
final class DirectRumble {
    private static final int OFF=-2, PHONE=-1;
    private static native boolean supported(long core);
    private static native void enable(long core,boolean enabled);
    private static native int strength(long core);

    private final RumblePulse pulses=new RumblePulse();
    private final RumblePulse.Options options=new RumblePulse.Options();
    private Vibrator sink;
    private int target=OFF;
    private boolean running,closed,nativeAttached,resetNative;

    /** Main thread lifecycle cut; immediately cancels any outstanding Android pulse. */
    synchronized void running(boolean enabled){
        if(closed)return;
        if(!enabled){
            // Activities stop observing InputDevice changes in the background.
            // Even an equal ID/descriptor may belong to a replacement on resume.
            options.retireControllers();
            if(target>=0)choose(null,OFF);
        }
        if(running==enabled)return;
        running=enabled;
        if(!enabled){
            cancelPulse();
            resetNative=true;
        }
    }

    /** Transient overlays do not retire the selected motor, but must stop all output. */
    synchronized void focused(boolean enabled){
        if(closed||pulses.focused()==enabled)return;
        if(pulses.focus(enabled))cancelSink();
        if(!enabled)resetNative=true;
    }

    synchronized void close(){
        running(false);
        closed=true;
        choose(null,OFF);
    }

    /** Call for removal/capability changes; never switch to a different motor automatically. */
    synchronized void deviceChanged(int id){
        if(id<0)return; // Phone/off are not InputDevice handles.
        options.retire(id);
        if(id==target)choose(null,OFF);
    }

    /** On the core owner: use after nativeFrame, or on a posted lifecycle cut. */
    synchronized void ownerFrame(long core){
        if(core==0){nativeAttached=false;return;}
        boolean desired=running && !closed && pulses.focused() && sink!=null;
        if(nativeAttached && (resetNative || !desired)){
            enable(core,false);
            nativeAttached=false;
        }
        boolean reattach=desired && !nativeAttached;
        resetNative=false;
        if(reattach){
            if(!supported(core)){choose(null,OFF);return;}
            enable(core,true);
            nativeAttached=true;
            return; // Wait for a fresh frame after attachment.
        }
        if(!nativeAttached)return;
        int action=pulses.onFrame(strength(core),SystemClock.uptimeMillis());
        try{
            if(action==RumblePulse.STOP)sink.cancel();
            else if(action>0){
                int amplitude=sink.hasAmplitudeControl()?action:VibrationEffect.DEFAULT_AMPLITUDE;
                sink.vibrate(VibrationEffect.createOneShot(RumblePulse.DURATION_MS,amplitude));
            }
        }catch(RuntimeException deviceGone){
            choose(null,OFF);
        }
    }

    private void cancelPulse(){
        if(pulses.stop())cancelSink();
    }
    private void cancelSink(){
        if(sink!=null)try{sink.cancel();}catch(RuntimeException deviceGone){/* finite pulse expires */}
    }

    private synchronized void choose(Vibrator vibrator,int id){
        cancelPulse();
        sink=vibrator;
        target=id;
        resetNative=true;
    }

    private static Vibrator handset(Context context){
        if(Build.VERSION.SDK_INT>=31){
            VibratorManager manager=context.getSystemService(VibratorManager.class);
            if(manager!=null)return manager.getDefaultVibrator();
        }
        return context.getSystemService(Vibrator.class);
    }

    @SuppressWarnings("deprecation")
    private static Vibrator controller(InputDevice device){
        // Use the same device gate when listing a motor and before selecting it.
        if(!GamepadBindings.visible(device))return null;
        try{
            if(Build.VERSION.SDK_INT>=31){
                return device.getVibratorManager().getDefaultVibrator();
            }
            return device.getVibrator();
        }catch(RuntimeException inaccessible){
            return null;
        }
    }

    private static boolean available(Vibrator vibrator){
        try{return vibrator!=null && vibrator.hasVibrator();}
        catch(RuntimeException inaccessible){return false;}
    }

    private static final class Choice {
        final int id;
        final String label;
        final RumblePulse.ControllerChoice controller;
        Choice(int id,String label,RumblePulse.ControllerChoice controller){
            this.id=id;this.label=label;this.controller=controller;
        }
    }

    void offer(Activity screen,Handler owner,LongSupplier core){
        if(owner==null)return;
        owner.post(()->{
            boolean ready=supported(core.getAsLong());
            screen.runOnUiThread(()->{
                if(screen.isFinishing() || screen.isDestroyed())return;
                if(!ready){
                    Toast.makeText(screen,"Este cartucho no tiene vibración emulada",Toast.LENGTH_SHORT).show();
                    return;
                }
                describeChoices(screen);
            });
        });
    }

    private synchronized void describeChoices(Activity screen){
        if(closed||!running)return;
        ArrayList<Choice> choices=new ArrayList<>();
        choices.add(new Choice(OFF,"Apagada",null));
        if(available(handset(screen)))choices.add(new Choice(PHONE,"Teléfono",null));
        for(int id:InputDevice.getDeviceIds()){
            InputDevice device=InputDevice.getDevice(id);
            if(available(controller(device))){
                RumblePulse.ControllerChoice row=new RumblePulse.ControllerChoice(id,device.getDescriptor(),device.getName());
                choices.add(new Choice(id,row.label(),row));
            }
        }
        String[] labels=new String[choices.size()];
        int[] ids=new int[choices.size()];
        int checked=0;
        for(int i=0;i<labels.length;i++){
            Choice choice=choices.get(i);
            labels[i]=choice.label;
            ids[i]=choice.id;
            if(choice.id==target)checked=i;
        }
        RumblePulse.Options.Lease lease=options.open(ids);
        AlertDialog picker=new AlertDialog.Builder(screen).setTitle("Vibración del cartucho")
            .setSingleChoiceItems(labels,checked,(dialog,index)->{
                select(screen,lease,choices.get(index));
                dialog.dismiss();
            }).setNegativeButton("Cancelar",null).create();
        picker.setOnDismissListener(dialog->endPicker(lease));
        picker.show();
    }
    private synchronized void endPicker(RumblePulse.Options.Lease lease){options.end(lease);}

    private synchronized void select(Activity screen,RumblePulse.Options.Lease lease,Choice choice){
        if(closed||!running)return;
        if(!options.consume(lease,choice.id)){
            Toast.makeText(screen,"La lista cambió. Abre Vibración para elegir de nuevo.",Toast.LENGTH_SHORT).show();
            return;
        }
        if(choice.id==OFF){choose(null,OFF);return;}
        Vibrator selected=null;
        if(choice.id==PHONE)selected=handset(screen);
        else{
            InputDevice device=InputDevice.getDevice(choice.id);
            if(GamepadBindings.visible(device) &&
                    choice.controller.matches(device.getId(),device.getDescriptor(),device.getName()))
                selected=controller(device);
        }
        if(available(selected))choose(selected,choice.id);
        else Toast.makeText(screen,"Ese dispositivo ya no ofrece vibración",Toast.LENGTH_SHORT).show();
    }
}
