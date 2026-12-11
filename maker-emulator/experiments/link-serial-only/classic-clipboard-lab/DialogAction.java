package app.gbamaker.classicclipboardlab;

import android.app.Activity;
import android.app.Instrumentation;
import android.app.UiAutomation;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.accessibility.AccessibilityNodeInfo;
import java.util.ArrayList;

/** Clicks one visible labelled Player control without copying its window or text into logs. */
public final class DialogAction extends Instrumentation {
    private String app,command;
    @Override public void onCreate(Bundle args){
        super.onCreate(args);
        app=args==null?null:args.getString("player");
        command=args==null?null:args.getString("command");
        start();
    }
    @Override public void onStart(){
        String result="CLIPBOARD_DIALOG_REFUSED";
        try{
            if(app==null||!app.matches("app\\.gbamaker\\.game\\.g[0-9a-f]{16}"))return;
            final String title,label;
            if("copy".equals(command)){title="Comparte la invitación fuera de Bluetooth";label="Copiar código";}
            else if("cancel".equals(command)){title="Comparte la invitación fuera de Bluetooth";label="Cancelar";}
            else if("paste".equals(command)){title="Invitación Bluetooth";label="Pegar código";}
            else if("connect".equals(command)){title="Invitación Bluetooth";label="Conectar";}
            else if("accept".equals(command)){title="Autorizar Link Bluetooth";label="Autorizar";}
            else if("reject".equals(command)){title="Autorizar Link Bluetooth";label="Rechazar";}
            else if("done".equals(command)){title="Link Bluetooth";label="Aceptar";}
            else return;
            UiAutomation ui=getUiAutomation(UiAutomation.FLAG_DONT_SUPPRESS_ACCESSIBILITY_SERVICES);
            long deadline=SystemClock.uptimeMillis()+7000;
            do{
                if(click(ui,title,label)){result="CLIPBOARD_DIALOG_CLICKED";return;}
                SystemClock.sleep(140);
            }while(SystemClock.uptimeMillis()<deadline);
        }catch(RuntimeException silent){/* Never emit node data. */}
        finally{
            Bundle b=new Bundle();b.putString("clipboard_dialog_status",result);
            finish("CLIPBOARD_DIALOG_CLICKED".equals(result)?Activity.RESULT_OK:Activity.RESULT_CANCELED,b);
        }
    }
    private boolean click(UiAutomation ui,String title,String label){
        AccessibilityNodeInfo root=ui.getRootInActiveWindow();
        if(root==null)return false;
        ArrayList<AccessibilityNodeInfo> seen=new ArrayList<>();seen.add(root);
        try{
            if(!app.contentEquals(root.getPackageName()==null?"":root.getPackageName()))return false;
            int titles=0,buttons=0;AccessibilityNodeInfo target=null;
            for(int i=0;i<seen.size() && seen.size()<256;i++){
                AccessibilityNodeInfo n=seen.get(i);
                if(n.isVisibleToUser() && n.getPackageName()!=null && app.contentEquals(n.getPackageName())){
                    String t=n.getText()==null?"":n.getText().toString();
                    if(title.equals(t))titles++;
                    if(label.equalsIgnoreCase(t) && n.isClickable() && n.isEnabled() &&
                       "android.widget.Button".contentEquals(n.getClassName())){
                        ++buttons;target=n;
                    }
                }
                for(int c=0;c<n.getChildCount() && seen.size()<256;c++){
                    AccessibilityNodeInfo child=n.getChild(c);
                    if(child!=null)seen.add(child);
                }
            }
            return seen.size()<256&&titles==1&&buttons==1&&target.performAction(AccessibilityNodeInfo.ACTION_CLICK);
        }finally{for(AccessibilityNodeInfo n:seen)n.recycle();}
    }
}
