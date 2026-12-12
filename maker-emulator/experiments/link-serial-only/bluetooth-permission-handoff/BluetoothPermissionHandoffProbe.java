package com.gitsnup.mgbaandroid;

import android.Manifest;
import android.accessibilityservice.AccessibilityServiceInfo;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.Instrumentation;
import android.app.UiAutomation;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.res.Resources;
import android.graphics.Rect;
import android.os.Bundle;
import android.os.ParcelFileDescriptor;
import android.os.SystemClock;
import android.view.InputDevice;
import android.view.MotionEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityWindowInfo;
import android.widget.Button;
import java.lang.reflect.Field;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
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
    private final java.util.Set<String> trustedSystemPackages=new java.util.HashSet<>();
    private final java.util.Set<String> observedWindows=new java.util.LinkedHashSet<>();
    private final java.util.Set<String> controllerNodes=new java.util.LinkedHashSet<>();
    private boolean sawController;

    private void trust(PackageManager pm,String pkg){
        try{
            ApplicationInfo app=pm.getApplicationInfo(pkg,0);
            if((app.flags&(ApplicationInfo.FLAG_SYSTEM|ApplicationInfo.FLAG_UPDATED_SYSTEM_APP))!=0)
                trustedSystemPackages.add(pkg);
        }catch(PackageManager.NameNotFoundException absent){/* Not installed or not visible. */}
    }
    private void prepareController(Host h)throws Exception{
        PackageManager pm=h.getPackageManager();
        PackageInfo self=pm.getPackageInfo(PKG,PackageManager.GET_PERMISSIONS);
        require(self.requestedPermissions!=null&&Arrays.asList(self.requestedPermissions).contains(PERMISSION),
            "lab APK omitted BLUETOOTH_CONNECT");
        android.content.pm.ResolveInfo runtime=pm.resolveActivity(
            new Intent("android.content.pm.action.REQUEST_PERMISSIONS"),PackageManager.MATCH_DEFAULT_ONLY);
        if(runtime!=null&&runtime.activityInfo!=null)trust(pm,runtime.activityInfo.packageName);
        for(String pkg:new String[]{"com.android.permissioncontroller","com.google.android.permissioncontroller",
            "com.android.packageinstaller","com.google.android.packageinstaller"})trust(pm,pkg);
        require(!trustedSystemPackages.isEmpty(),"no trusted OS permission controller is visible");
        android.util.Log.i("MakerBtPermission","trusted OS permission packages="+trustedSystemPackages
            +" bluetoothFeature="+pm.hasSystemFeature(PackageManager.FEATURE_BLUETOOTH)
            +" locale="+java.util.Locale.getDefault());
    }
    private List<AccessibilityNodeInfo> controllerRoots(){
        List<AccessibilityNodeInfo> roots=new ArrayList<>();
        AccessibilityNodeInfo active=getUiAutomation().getRootInActiveWindow();
        if(active!=null)roots.add(active);
        for(AccessibilityWindowInfo window:getUiAutomation().getWindows()){
            AccessibilityNodeInfo root=window.getRoot();
            if(root!=null)roots.add(root);
        }
        List<AccessibilityNodeInfo> trusted=new ArrayList<>();
        for(AccessibilityNodeInfo root:roots){
            if(root.getPackageName()==null)continue;
            String pkg=root.getPackageName().toString();
            if(observedWindows.size()<12)observedWindows.add(pkg);
            if(trustedSystemPackages.contains(pkg)){sawController=true;trusted.add(root);}
        }
        return trusted;
    }
    private boolean tap(AccessibilityNodeInfo node){
        if(node.performAction(AccessibilityNodeInfo.ACTION_CLICK))return true;
        Rect bounds=new Rect();
        node.getBoundsInScreen(bounds);
        if(bounds.isEmpty())return false;
        long now=SystemClock.uptimeMillis();
        MotionEvent down=MotionEvent.obtain(now,now,MotionEvent.ACTION_DOWN,bounds.centerX(),bounds.centerY(),0);
        MotionEvent up=MotionEvent.obtain(now,now+25,MotionEvent.ACTION_UP,bounds.centerX(),bounds.centerY(),0);
        down.setSource(InputDevice.SOURCE_TOUCHSCREEN);up.setSource(InputDevice.SOURCE_TOUCHSCREEN);
        try{return getUiAutomation().injectInputEvent(down,true)&&getUiAutomation().injectInputEvent(up,true);}
        finally{down.recycle();up.recycle();}
    }
    private boolean denyPrompt(Host h){
        for(AccessibilityNodeInfo root:controllerRoots()){
            String pkg=root.getPackageName().toString();
            String denyText=null;
            try{
                Resources r=h.getPackageManager().getResourcesForApplication(pkg);
                int id=r.getIdentifier("grant_dialog_button_deny","string",pkg);
                if(id!=0)denyText=r.getString(id);
            }catch(PackageManager.NameNotFoundException absent){/* Resource-ID path remains available. */}
            ArrayDeque<AccessibilityNodeInfo> todo=new ArrayDeque<>();
            todo.add(root);
            for(int i=0;!todo.isEmpty()&&i<96;i++){
                AccessibilityNodeInfo node=todo.removeFirst();
                String id=node.getViewIdResourceName();
                CharSequence text=node.getText();
                if(controllerNodes.size()<24&&id!=null)controllerNodes.add(id);
                boolean isDeny=(pkg+":id/permission_deny_button").equals(id)
                    ||(denyText!=null&&text!=null&&denyText.contentEquals(text))
                    ||(java.util.Locale.getDefault().getLanguage().equals("en")&&text!=null
                       &&"Don't allow".equals(text.toString().replace('’','\'')));
                if(node.getPackageName()!=null&&pkg.contentEquals(node.getPackageName())&&node.isVisibleToUser()&&node.isEnabled()
                    &&node.isClickable()&&isDeny&&tap(node))return true;
                for(int n=0;n<node.getChildCount();n++){
                    AccessibilityNodeInfo child=node.getChild(n);
                    if(child!=null)todo.add(child);
                }
            }
        }
        return false;
    }
    // Diagnostic only. Never uses a shell permission grant or injects a hardcoded coordinate.
    private Thread snapshot(String stage){
        Thread t=new Thread(()->{
            snapshotCommand(stage,"dumpsys -t 4 activity activities",
                "GrantPermissionsActivity|topResumedActivity|mResumedActivity|state=|mVisibleRequested");
            snapshotCommand(stage,"dumpsys -t 4 window windows",
                "GrantPermissionsActivity|mCurrentFocus|mFocusedApp|mDrawState|mHasSurface|isOnScreen");
        },"permission-window-snapshot");
        t.setDaemon(true);t.start();return t;
    }
    private void snapshotCommand(String stage,String command,String pattern){
        java.util.regex.Pattern keep=java.util.regex.Pattern.compile(pattern);
        try(java.io.BufferedReader reader=new java.io.BufferedReader(new java.io.InputStreamReader(
                new ParcelFileDescriptor.AutoCloseInputStream(getUiAutomation().executeShellCommand(command))))){
            int budget=28;
            for(String line;(line=reader.readLine())!=null&&budget>0;){
                if(keep.matcher(line).find()){
                    android.util.Log.i("MakerBtPermission",stage+" "+line.trim());budget--;
                }
            }
        }catch(java.io.IOException | RuntimeException unavailable){
            android.util.Log.w("MakerBtPermission",stage+" diagnostic unavailable",unavailable);
        }
    }
    private String diagnostics(Host h){
        return "sawController="+sawController+" windows="+observedWindows+" controllerIds="+controllerNodes
            +" foreground="+h.foreground+" focus="+h.hasWindowFocus()+" callbacks="+h.callbacks
            +" permissionResult="+h.grantResult;
    }
    @Override public void onCreate(Bundle args){super.onCreate(args);start();}
    @Override public void onStart(){
        Bundle out=new Bundle();
        Host host=null;int result=Activity.RESULT_CANCELED;
        try{
            // Connect automation before dispatching any permission UI.
            UiAutomation automation=getUiAutomation();
            AccessibilityServiceInfo info=automation.getServiceInfo();
            info.flags|=AccessibilityServiceInfo.FLAG_REPORT_VIEW_IDS
                |AccessibilityServiceInfo.FLAG_RETRIEVE_INTERACTIVE_WINDOWS;
            automation.setServiceInfo(info);
            Host h=(Host)startActivitySync(hostIntent());
            host=h;
            prepareController(h);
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
                require(controllerRoots().isEmpty()&&h.callbacks==0,"retired Continue activated Android permission UI");
                SystemClock.sleep(100);
            }while(SystemClock.uptimeMillis()<quietUntil);
            onMain(()->{
                require(h.foreground&&current(h)==dialogs[1]&&dialogs[1].isShowing(),"retired callback altered current prompt");
                require(buttons[1].performClick(),"could not enqueue current Continue");
            });
            // Allow for a cold PermissionController. A root shell is not the rendered prompt.
            long launchDeadline=SystemClock.uptimeMillis()+25000;
            long firstWindow=0;
            Thread whileOpening=null;
            boolean denied=false;
            do{
                denied=denyPrompt(h);
                long now=SystemClock.uptimeMillis();
                if(sawController&&firstWindow==0){
                    firstWindow=now;
                    android.util.Log.i("MakerBtPermission","OS controller window observed");
                }
                if(firstWindow!=0&&!denied&&whileOpening==null&&now-firstWindow>=10000)
                    whileOpening=snapshot("controller opening");
                if(denied||h.callbacks!=0||now>=(firstWindow==0?launchDeadline:firstWindow+45000))break;
                SystemClock.sleep(250);
            }while(true);
            if(!denied){
                Thread beforeExit=snapshot("before verdict");
                beforeExit.join(9000);
            }
            String state=diagnostics(h);
            require(denied,(h.callbacks>0?"OS returned before a UI denial: ":sawController
                ?"OS dialog surfaced but deny control was not actionable: "
                :"no OS permission dialog surfaced: ")+state);
            android.util.Log.i("MakerBtPermission","real OS deny selected: "+state);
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
