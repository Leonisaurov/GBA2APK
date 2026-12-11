package com.gitsnup.mgbaandroid;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.DialogInterface;

/** Main-thread presentation. The bridge holds no socket or emulator. */
final class DirectBattleResumeUi {
    interface Choice {void choose(boolean accept);}
    private final Activity activity;
    private AlertDialog dialog;
    private long generation;
    DirectBattleResumeUi(Activity activity){this.activity=activity;}
    private boolean present(){return !activity.isFinishing()&&!activity.isDestroyed();}
    void offer(long id,Choice choice){
        if(!present()||id<=generation)return;
        dismiss();generation=id;
        dialog=new AlertDialog.Builder(activity).setTitle("¿Retomar el 2 contra 2?")
            .setMessage("La pelea está en pausa. Solo se retoma si tu amigo confirma y coincide el último turno.")
            .setNegativeButton("Rechazar",(d,w)->choose(d,id,choice,false))
            .setPositiveButton("Retomar",(d,w)->choose(d,id,choice,true))
            .setOnCancelListener(d->choose(d,id,choice,false)).create();
        dialog.setCanceledOnTouchOutside(false);
        dialog.show();
    }
    private void choose(DialogInterface source,long id,Choice choice,boolean yes){
        if(generation!=id||dialog!=source||!present())return;
        dialog=null;choice.choose(yes);
    }
    void waiting(long id,Runnable cancellation){
        if(!present()||generation!=id)return;
        dismiss();
        dialog=new AlertDialog.Builder(activity).setTitle("Esperando a tu amigo")
            .setMessage("La pelea sigue en pausa mientras se verifica la conexión y el último turno.")
            .setNegativeButton("Cancelar",(d,w)->act(d,id,cancellation))
            .setOnCancelListener(d->act(d,id,cancellation)).create();
        dialog.setCanceledOnTouchOutside(false);
        dialog.show();
    }
    void stillPaused(long id,Runnable exit){
        if(!present()||generation>id)return;
        dismiss();generation=id;
        dialog=new AlertDialog.Builder(activity).setTitle("La pelea sigue en pausa")
            .setMessage("No se aplicó otro turno. Puedes cerrar el juego sin guardar este combate.")
            .setNegativeButton("Mantener pausa",null)
            .setPositiveButton("Cerrar juego",(d,w)->act(d,id,exit)).create();
        dialog.show();
    }
    void noReserve(long id,Runnable exit){
        if(!present()||generation>id)return;
        dismiss();generation=id;
        dialog=new AlertDialog.Builder(activity).setTitle("No hay sustituto disponible")
            .setMessage("Ese jugador no tiene reservas disponibles. El combate queda en pausa; no se usará el equipo de la otra persona.")
            .setPositiveButton("Cerrar juego",(d,w)->act(d,id,exit)).setCancelable(false).create();
        dialog.show();
    }
    private void act(DialogInterface source,long id,Runnable action){
        if(!present()||generation!=id||dialog!=source)return;
        dialog=null;action.run();
    }
    void finish(long id){if(generation==id)dismiss();}
    void dismiss(){
        if(dialog!=null){AlertDialog old=dialog;dialog=null;old.dismiss();}
    }
}
