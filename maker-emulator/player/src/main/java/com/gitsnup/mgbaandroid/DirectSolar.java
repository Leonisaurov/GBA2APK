package com.gitsnup.mgbaandroid;

import android.app.Activity;
import android.app.AlertDialog;
import android.os.Handler;
import android.widget.Toast;
import java.util.function.LongSupplier;

/** Manual Boktai cartridge accessory. All JNI work stays on the core owner. */
final class DirectSolar {
    private DirectSolar() {}
    private static native int level(long core);
    private static native int set(long core,int level);

    static void offer(Activity screen,Handler owner,LongSupplier core) {
        if (owner==null) return;
        owner.post(()->{
            long expected=core.getAsLong();
            int current=level(expected);
            screen.runOnUiThread(()->{
                if (screen.isFinishing() || screen.isDestroyed()) return;
                if (current<0) {
                    Toast.makeText(screen,"Este juego no tiene sensor solar",Toast.LENGTH_SHORT).show();
                    return;
                }
                String[] levels=new String[11];
                for(int i=0;i<levels.length;i++) levels[i]=Integer.toString(i);
                levels[0]="0 · Sombra"; levels[10]="10 · Sol intenso";
                new AlertDialog.Builder(screen).setTitle("Sensor solar emulado")
                    .setSingleChoiceItems(levels,current,(dialog,choice)->{
                        dialog.dismiss();
                        owner.post(()->{
                            long active=core.getAsLong();
                            if(active==expected) set(active,choice);
                        });
                    })
                    .setNegativeButton("Cancelar",null)
                    .show();
            });
        });
    }
}
