package com.gitsnup.mgbaandroid;

import android.app.AlertDialog;
import android.content.Context;
import android.graphics.Bitmap;
import android.view.ViewGroup;
import android.widget.*;
import java.text.DateFormat;
import java.util.Date;
import java.util.function.IntConsumer;

final class SlotPicker {
    private final Context context;
    private final SlotPreviewStore.Entry[] entries;
    private final boolean load;
    private final IntConsumer select;
    SlotPicker(Context context,SlotPreviewStore.Entry[] entries,boolean load,IntConsumer select){
        this.context=context;this.entries=entries;this.load=load;this.select=select;
    }
    private int dp(int v){return Math.round(v*context.getResources().getDisplayMetrics().density);}
    void show(){
        ScrollView scroll=new ScrollView(context);
        LinearLayout rows=new LinearLayout(context);
        rows.setOrientation(LinearLayout.VERTICAL);
        rows.setPadding(dp(16),dp(8),dp(16),dp(8));
        scroll.addView(rows);
        AlertDialog dialog=new AlertDialog.Builder(context)
            .setTitle(load?"Cargar ranura":"Guardar en ranura")
            .setView(scroll).setNegativeButton("Cancelar",null).create();
        for(SlotPreviewStore.Entry entry:entries){
            LinearLayout row=new LinearLayout(context);
            row.setGravity(android.view.Gravity.CENTER_VERTICAL);
            row.setMinimumHeight(dp(76));
            if(entry.image!=null){
                ImageView thumbnail=new ImageView(context);
                thumbnail.setImageBitmap(Bitmap.createBitmap(entry.image,SlotPreviewStore.WIDTH,
                    SlotPreviewStore.HEIGHT,Bitmap.Config.ARGB_8888));
                thumbnail.setImportantForAccessibility(android.view.View.IMPORTANT_FOR_ACCESSIBILITY_NO);
                row.addView(thumbnail,new LinearLayout.LayoutParams(dp(84),dp(56)));
            }
            Button label=new Button(context);
            label.setAllCaps(false);
            String info=entry.occupied?(entry.modified>0?DateFormat.getDateTimeInstance(
                DateFormat.SHORT,DateFormat.SHORT).format(new Date(entry.modified)):"Guardada"):"Vacía";
            if(entry.occupied&&entry.image==null)info+=" · Sin miniatura";
            label.setText("Ranura "+entry.slot+"\n"+info);
            label.setEnabled(!load||entry.occupied);
            label.setMinimumHeight(dp(62));
            row.addView(label,new LinearLayout.LayoutParams(0,ViewGroup.LayoutParams.WRAP_CONTENT,1));
            rows.addView(row,new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,ViewGroup.LayoutParams.WRAP_CONTENT));
            label.setOnClickListener(v->{
                if(!load&&entry.occupied){
                    new AlertDialog.Builder(context).setTitle("¿Sobrescribir ranura "+entry.slot+"?")
                        .setMessage("Se reemplazará el estado de esta ranura, no el guardado del cartucho.")
                        .setNegativeButton("Cancelar",null).setPositiveButton("Sobrescribir",(d,w)->{
                            dialog.dismiss();select.accept(entry.slot);
                        }).show();
                }else{dialog.dismiss();select.accept(entry.slot);}
            });
        }
        dialog.show();
    }
}
