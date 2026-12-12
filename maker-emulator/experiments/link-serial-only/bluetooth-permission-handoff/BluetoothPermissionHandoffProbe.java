package com.gitsnup.mgbaandroid;

import android.Manifest;
import android.accessibilityservice.AccessibilityServiceInfo;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.Instrumentation;
import android.app.UiAutomation;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.accessibility.AccessibilityNodeInfo;
import android.widget.Button;
import java.lang.reflect.Field;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

public final class BluetoothPermissionHandoffProbe extends Instrumentation {
    private static final String PKG="app.gbamaker.bluetoothpermissionlab";
    private static final String PERMISSION=Manifest.permission.BLUETOOTH_CONNECT;
    private interface Checked {void run() throws Exception;}
    public static final class Host extends Activity {
        volatile boolean foreground;
        volatile CountDownLatch resumed=new CountDownLatch(1),paused=new CountDownLatch(1);
        final CountDownLatch permissionResult=new CountDownLatch(1);
        volatile int callbacks;
        volatile int grantResult=Integer.MIN_VALUE;
        ClassicLinkPanel panel;
        @Override protected void onResume(){
            super.onResume();
            foreground=true;
            if(panel!=null)panel.resume();
            resumed.countDown();
        }
        @Override protected void onPause(){
            foreground=false;
            if(panel!=null&&!panel.mayPauseForCopy())panel.pause();
            paused.countDown();
            super.onPause();
        }
        @Override public void onRequestPermissionsResult(int request,String[] names,int[] grants){
            super.onRequestPermissionsResult(request,names,grants);
            if(request==ClassicLinkPanel.REQUEST){
                callbacks++;
                if(names.length==1&&PERMISSION.equals(names[0])&&grants.length==1)grantResult=grants[0];
                if(panel!=null)panel.result();
                permissionResult.countDown();
            }
        }
    }
    private static void require(boolean b,String message){if(!b)throw new AssertionError(message);}
    private void onMain(Checked c)throws Exception{
        AtomicReference<Throwable> failure=new AtomicReference<>();
        runOnMainSync(()->{try{c.run();}catch(Throwable t){failure.set(t);}});
        if(failure.get()!=null)throw new AssertionError("main-thread: "+failure.get(),failure.get());
    }
    private Intent hostIntent(){return new Intent().setClassName(PKG,Host.class.getName())
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);}
    private static AlertDialog current(Host host)throws Exception{
        Field f=ClassicLinkPanel.class.getDeclaredField("dialog");
        f.setAccessible(true);
        return (AlertDialog)f.get(host.panel);
    }
    private static Button open(Host host)throws Exception{
        host.panel.show();
        AlertDialog d=current(host);
        require(d!=null&&d.isShowing(),"no live Bluetooth permission dialog");
        Button b=d.getButton(AlertDialog.BUTTON_POSITIVE);
        require(b!=null&&"Continuar".contentEquals(b.getText()),"did not reach the production permission action");
        return b;
    }
    private AccessibilityNodeInfo permissionWindow(){
        AccessibilityNodeInfo root=getUiAutomation().getRootInActiveWindow();
        if(root==null||root.getPackageName()==null)return null;
        String pkg=root.getPackageName().toString();
        return pkg.endsWith(".permissioncontroller")?root:null;
    }
    private boolean denyPrompt() {
        AccessibilityNodeInfo root=permissionWindow();
        if(root==null)return false;
        List<AccessibilityNodeInfo> buttons=root.findAccessibilityNodeInfosByViewId(
            root.getPackageName()+":id/permission_deny_button");
        for(AccessibilityNodeInfo b:buttons)if(b.performAction(AccessibilityNodeInfo.ACTION_CLICK))return true;
        return false;
    }
    @Override public void onCreate(Bundle args){super.onCreate(args);start();}
    @Override public void onStart(){
        Bundle out=new Bundle();
        Host host=null;int result=Activity.RESULT_CANCELED;
        try{
            // Connect automation before dispatching any permission UI.
            UiAutomation automation=getUiAutomation();
            AccessibilityServiceInfo info=automation.getServiceInfo();
            info.flags|=AccessibilityServiceInfo.FLAG_REPORT_VIEW_IDS;
            automation.setServiceInfo(info);
            Host h=(Host)startActivitySync(hostIntent());
            host=h;
            require(h.resumed.await(15,TimeUnit.SECONDS),"initial activity did not resume");
            Button[] buttons=new Button[2];
            AlertDialog[] dialogs=new AlertDialog[2];
            onMain(()->{
                require(h.checkSelfPermission(PERMISSION)==PackageManager.PERMISSION_DENIED,"expected fresh ungranted install");
                h.panel=new ClassicLinkPanel(h,()->h.foreground,
                    (role,channel)->{throw new AssertionError("unexpected channel admission");},
                    ()->{throw new AssertionError("unexpected channel leave");});
                buttons[0]=open(h);dialogs[0]=current(h);
                h.paused=new CountDownLatch(1);h.resumed=new CountDownLatch(1);
                require(h.moveTaskToBack(true),"could not move behind Home");
            });
            require(h.paused.await(15,TimeUnit.SECONDS),"did not pause");
            onMain(()->require(!h.foreground&&current(h)==null&&!dialogs[0].isShowing(),"background did not retire first prompt"));
            getTargetContext().startActivity(hostIntent());
            require(h.resumed.await(15,TimeUnit.SECONDS),"did not resume after Home");
            onMain(()->{
                buttons[1]=open(h);dialogs[1]=current(h);
                require(dialogs[0]!=dialogs[1]&&buttons[0].performClick(),"could not enqueue retired Continue");
            });
            waitForIdleSync();
            long quietUntil=SystemClock.uptimeMillis()+2000;
            do{
                require(permissionWindow()==null&&h.callbacks==0,"retired Continue activated Android permission UI");
                SystemClock.sleep(100);
            }while(SystemClock.uptimeMillis()<quietUntil);
            onMain(()->{
                require(h.foreground&&current(h)==dialogs[1]&&dialogs[1].isShowing(),"retired callback altered current prompt");
                require(buttons[1].performClick(),"could not enqueue current Continue");
            });
            long deadline=SystemClock.uptimeMillis()+15000;
            boolean denied=false;
            do{
                denied=denyPrompt();
                if(!denied)SystemClock.sleep(100);
            }while(!denied&&SystemClock.uptimeMillis()<deadline);
            require(denied,"current Continue did not produce actionable Android permission UI");
            require(h.permissionResult.await(15,TimeUnit.SECONDS),"actual permission callback did not arrive");
            waitForIdleSync();
            onMain(()->require(h.callbacks==1&&h.grantResult==PackageManager.PERMISSION_DENIED
                &&h.checkSelfPermission(PERMISSION)==PackageManager.PERMISSION_DENIED,
                "denial did not reach the production panel exactly once"));
            out.putString("link_bt_permission_handoff","LINK_BT_PERMISSION_HANDOFF_OK");
            result=Activity.RESULT_OK;
        }catch(Throwable t){
            android.util.Log.e("MakerBtPermission","instrumentation failed",t);
            out.putString("link_bt_permission_error",t.toString());
        }finally{
            if(host!=null){Host h=host;runOnMainSync(()->{if(h.panel!=null)h.panel.destroy();h.finish();});}
        }
        finish(result,out);
    }
}
