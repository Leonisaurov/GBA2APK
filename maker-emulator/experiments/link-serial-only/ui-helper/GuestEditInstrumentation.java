package app.gbamaker.linklabui;

import android.app.Activity;
import android.app.Instrumentation;
import android.app.UiAutomation;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.accessibility.AccessibilityNodeInfo;
import java.io.File;
import java.io.FileInputStream;
import java.util.ArrayList;
import java.util.Arrays;

/** Self-targeted disposable helper: only sets the focused guest editor. */
public final class GuestEditInstrumentation extends Instrumentation {
    private static final String HELPER="app.gbamaker.linklabui", FILE="guest-invite";
    private static final String TITLE="Pega la invitación", BUTTON="Unirme";
    private String app;

    @Override public void onCreate(Bundle args) {
        super.onCreate(args);
        app=args==null?null:args.getString("guest");
        start();
    }

    private String invitation(File file) throws java.io.IOException {
        byte[] raw=new byte[121];
        try(FileInputStream in=new FileInputStream(file)){
            int off=0;
            while(off<raw.length){
                int n=in.read(raw,off,raw.length-off);
                if(n<0)break;
                if(n==0) return null;
                off+=n;
            }
            return GuestEditorPolicy.invite(raw,off);
        }finally{
            Arrays.fill(raw,(byte)0);
            file.delete();
        }
    }

    private static String str(CharSequence text){return text==null?"":text.toString();}

    private static final class Tree implements AutoCloseable {
        final ArrayList<AccessibilityNodeInfo> nodes=new ArrayList<>();
        AccessibilityNodeInfo field;
        Tree(UiAutomation automation,String app){
            AccessibilityNodeInfo root=automation.getRootInActiveWindow();
            if(root==null)return;
            nodes.add(root);
            try{
                boolean owned=app.contentEquals(str(root.getPackageName()));
                int titles=0,positive=0,editors=0;
                AccessibilityNodeInfo match=null;
                for(int i=0;i<nodes.size()&&nodes.size()<256;i++){
                    AccessibilityNodeInfo n=nodes.get(i);
                    if(app.contentEquals(str(n.getPackageName()))){
                        if(TITLE.contentEquals(str(n.getText()))&&n.isVisibleToUser())titles++;
                        String type=str(n.getClassName());
                        if(BUTTON.contentEquals(str(n.getText()))&&"android.widget.Button".equals(type)&&
                           n.isVisibleToUser()&&n.isEnabled()&&n.isClickable())positive++;
                        if("android.widget.EditText".equals(type)){
                            editors++;
                            if(n.isVisibleToUser()&&n.isEnabled()&&n.isEditable()&&n.isFocused()&&
                               n.getActionList().contains(AccessibilityNodeInfo.AccessibilityAction.ACTION_SET_TEXT))
                                match=n;
                        }
                    }
                    for(int c=0;c<n.getChildCount()&&nodes.size()<256;c++){
                        AccessibilityNodeInfo child=n.getChild(c);
                        if(child!=null)nodes.add(child);
                    }
                }
                if(nodes.size()<256&&GuestEditorPolicy.exactForm(owned,titles,positive,editors,match!=null))
                    field=match;
            }catch(RuntimeException problem){
                close();
                throw problem;
            }
        }
        @Override public void close(){
            for(AccessibilityNodeInfo node:nodes)node.recycle();
            nodes.clear();
            field=null;
        }
    }

    @Override public void onStart(){
        String status="LINK_HELPER_BAD_TARGET";
        File file=null;
        UiAutomation automation=null;
        try{
            // Instrumentation targets only this helper (launch cannot restart Player).
            if(!HELPER.equals(getTargetContext().getPackageName()))return;
            file=new File(getTargetContext().getFilesDir(),FILE);
            if(!GuestEditorPolicy.isGuestPackage(app))return;
            String exact=invitation(file);
            if(exact==null){status="LINK_HELPER_BAD_INPUT";return;}
            automation=getUiAutomation(UiAutomation.FLAG_DONT_SUPPRESS_ACCESSIBILITY_SERVICES);
            status="LINK_HELPER_FORM_UNVERIFIED";
            long limit=SystemClock.uptimeMillis()+7000;
            boolean set=false;
            do{
                try(Tree t=new Tree(automation,app)){
                    if(t.field!=null){
                        String previous=str(t.field.getText());
                        if(exact.equals(previous)){
                            if(set)status="LINK_HELPER_SET_EXACT";
                            else status="LINK_HELPER_ALREADY_EXACT";
                            return;
                        }
                        if(!GuestEditorPolicy.mayFill(previous,exact)){
                            status="LINK_HELPER_REFUSED_OVERWRITE";return;
                        }
                        if(!set){
                            Bundle args=new Bundle();
                            try{
                                args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE,exact);
                                set=t.field.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT,args);
                            }finally{
                                args.clear();
                            }
                            if(!set){status="LINK_HELPER_SET_REFUSED";return;}
                            status="LINK_HELPER_SET_NOT_VERIFIED";
                        }
                    }
                }
                SystemClock.sleep(120);
            }while(SystemClock.uptimeMillis()<limit);
        }catch(java.io.IOException|RuntimeException failure){
            status="LINK_HELPER_RUNTIME_FAILURE";
        }finally{
            if(file!=null)file.delete();
            Bundle result=new Bundle();
            result.putString("link_lab_status",status);
            boolean pass="LINK_HELPER_SET_EXACT".equals(status)||"LINK_HELPER_ALREADY_EXACT".equals(status);
            finish(pass?Activity.RESULT_OK:Activity.RESULT_CANCELED,result);
        }
    }
}
