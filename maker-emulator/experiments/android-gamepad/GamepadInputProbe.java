package com.gitsnup.mgbaandroid;

import android.app.AlertDialog;
import android.app.Instrumentation;
import android.content.Intent;
import android.hardware.input.InputManager;
import android.graphics.Rect;
import android.view.View;
import android.view.accessibility.AccessibilityNodeInfo;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.ParcelFileDescriptor;
import android.os.SystemClock;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.Window;
import android.view.MotionEvent;
import java.io.FileOutputStream;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.lang.reflect.Field;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Proxy;
import java.nio.charset.StandardCharsets;
import java.util.function.BooleanSupplier;
import java.util.concurrent.ConcurrentLinkedDeque;

/** Starts real Player; writes to the stock AOSP guest uinput tool as shell, never as host root. */
public final class GamepadInputProbe extends Instrumentation {
    private static final int A=1, B=2, RIGHT=16, UP=64;
    private static final int EV_KEY=1, EV_ABS=3, BTN_SOUTH=304, BTN_EAST=305;
    private static final int ABS_X=0, ABS_Y=1, ABS_HAT0X=16, ABS_HAT0Y=17;
    private static final String PKG="app.gbamaker.gamepadinputlab";
    private static final String PREFIX="Maker QA controller ";
    // 0/1 active pads, 2 keyboard, 3..5 differential probes run only on first pad failure.
    private final FileOutputStream[] writers=new FileOutputStream[6];
    private final Feed[] out=new Feed[6],err=new Feed[6];
    private final ConcurrentLinkedDeque<String> publication=new ConcurrentLinkedDeque<>();
    private final long[] submitted=new long[6];
    private HandlerThread inputObserverThread;
    private InputManager.InputDeviceListener inputObserver;
    private InputManager observedManager;
    private final ConcurrentLinkedDeque<String> dispatch=new ConcurrentLinkedDeque<>();
    private volatile boolean firstPadAck;
    private Window.Callback observedCallback;
    private static final class Feed {
        final StringBuilder text=new StringBuilder();
        volatile boolean ended;
        Feed(ParcelFileDescriptor fd,String name){
            Thread worker=new Thread(()->{
                try(BufferedReader r=new BufferedReader(new InputStreamReader(
                    new ParcelFileDescriptor.AutoCloseInputStream(fd),StandardCharsets.UTF_8))){
                    // uinput emits JSON without a newline; do not block until EOF.
                    char[] chunk=new char[256];
                    for(int n;(n=r.read(chunk))!=-1;)synchronized(text){
                        if(text.length()<3500)text.append(chunk,0,Math.min(n,3500-text.length()));
                    }
                }catch(Exception e){synchronized(text){text.append(e.getClass().getSimpleName()).append(';');}}
                finally{ended=true;}
            },"guest-uinput-"+name);
            worker.setDaemon(true);worker.start();
        }
        String data(){synchronized(text){return text.toString();}}
    }
    private void require(boolean ok,String reason){if(!ok)throw new AssertionError(reason);}
    private void await(String condition,BooleanSupplier predicate) {
        long stop=SystemClock.uptimeMillis()+12000;
        do{if(predicate.getAsBoolean())return;SystemClock.sleep(50);}while(SystemClock.uptimeMillis()<stop);
        throw new AssertionError("Timed out: "+condition);
    }
    private void write(int slot,String json)throws Exception{
        writers[slot].write((json+"\n").getBytes(StandardCharsets.UTF_8));
        writers[slot].flush();
    }
    private static String abs(int code,int bound,int flat){
        return "{\"code\":"+code+",\"info\":{\"value\":0,\"minimum\":"+(-bound)
            +",\"maximum\":"+bound+",\"fuzz\":0,\"flat\":"+flat+",\"resolution\":0}}";
    }
    private static String layout(int slot,String bus,boolean axes){
        return "{\"command\":\"register\",\"id\":1,\"name\":\""+PREFIX+slot
            +"\",\"vid\":4660,\"pid\":"+(21504+slot)+",\"bus\":\""+bus
            +"\",\"configuration\":[{\"type\":\"UI_SET_EVBIT\",\"data\":[\"EV_KEY\""
            +(axes?",\"EV_ABS\"]},":"]},")
            +"{\"type\":\"UI_SET_KEYBIT\",\"data\":[304,305,307,308,310,311,314,315]}"
            +(axes?",{\"type\":\"UI_SET_ABSBIT\",\"data\":[0,1,16,17]}],\"abs_info\":["
            +abs(ABS_X,100,12)+","+abs(ABS_Y,100,12)+","+abs(ABS_HAT0X,1,0)+","+abs(ABS_HAT0Y,1,0)+"]}":"]}");
    }
    private void open(int slot,String config)throws Exception{
        ParcelFileDescriptor[] pipes=getUiAutomation().executeShellCommandRwe("uinput -");
        require(pipes!=null&&pipes.length==3,"guest shell did not expose independent stdout and stderr");
        out[slot]=new Feed(pipes[0],slot+"-out");err[slot]=new Feed(pipes[2],slot+"-err");
        writers[slot]=new ParcelFileDescriptor.AutoCloseOutputStream(pipes[1]);
        submitted[slot]=SystemClock.uptimeMillis();
        write(slot,config);
        write(slot,"{\"command\":\"sync\",\"id\":1,\"syncToken\":\"maker-hid-"+slot+"\"}");
    }
    private void register(int slot)throws Exception{
        open(slot,layout(slot,slot==0?"bluetooth":"usb",true));
    }
    private void keyboard()throws Exception{
        open(2,"{\"command\":\"register\",\"id\":1,\"name\":\""+PREFIX+"2"
            +"\",\"vid\":4660,\"pid\":21506,\"bus\":\"usb\",\"configuration\":["
            +"{\"type\":100,\"data\":[1]},{\"type\":101,\"data\":["
            +"16,17,18,19,20,21,22,23,24,25,30,31,32,33,34,35,36,37,38,44,45,46,47,48,49,50]}]}");
    }
    private boolean synced(int slot){return out[slot]!=null&&out[slot].data().contains("\"maker-hid-"+slot+"\"");}
    private void watchPublicInputManager(InputManager im){
        observedManager=im;
        inputObserverThread=new HandlerThread("HID application publication observer");
        inputObserverThread.start();
        inputObserver=new InputManager.InputDeviceListener(){
            private void capture(String kind,int id){
                InputDevice d=im.getInputDevice(id);
                publication.add(SystemClock.uptimeMillis()+":"+kind+":"+id+":"+(d==null?"none":
                    d.getName()+":"+d.getVendorId()+"/"+d.getProductId()+":"+Integer.toHexString(d.getSources())));
                while(publication.size()>32)publication.poll();
            }
            @Override public void onInputDeviceAdded(int id){capture("added",id);}
            @Override public void onInputDeviceChanged(int id){capture("changed",id);}
            @Override public void onInputDeviceRemoved(int id){capture("removed",id);}
        };
        im.registerInputDeviceListener(inputObserver,new Handler(inputObserverThread.getLooper()));
    }
    private void available(InputManager im,int slot,String name){
        // Guest uinput sync confirms that its device command ran. Shell creation
        // and InputReader logging do not mean an application's cached IDs changed.
        long stop=SystemClock.uptimeMillis()+30000;
        while(!synced(slot)&&!out[slot].ended&&SystemClock.uptimeMillis()<stop)SystemClock.sleep(200);
        require(synced(slot),name+": no stock uinput sync, exited="+out[slot].ended);
        long ack=SystemClock.uptimeMillis();
        phase(name+": guest sync after "+(ack-submitted[slot])+" ms");
        stop=ack+35000;
        do{
            InputDevice device=lookup(im,slot);
            if(device!=null){
                phase(name+": Android API published exact "+device.getName()+" id="+device.getId()
                    +" at +"+(SystemClock.uptimeMillis()-ack)+" ms");
                return;
            }
            if(out[slot].ended)break;
            SystemClock.sleep(200);
        }while(SystemClock.uptimeMillis()<stop);
        throw new AssertionError(name+": guest sync received but exact Android InputManager id never published; exited="
            +out[slot].ended+"; "+publication);
    }
    private void describe(InputManager im,Bundle result){
        for(int slot=0;slot<writers.length;slot++)if(out[slot]!=null){
            InputDevice device=lookup(im,slot);
            result.putString("uinput_"+slot,"found="+(device!=null)
                +" source=0x"+Integer.toHexString(device==null?0:device.getSources())
                +" synced="+synced(slot)+" exit="+out[slot].ended+" stdout="+out[slot].data()+" stderr="+err[slot].data());
        }
        result.putString("android_input_callbacks",publication.toString());
        StringBuilder list=new StringBuilder();
        for(int id:im.getInputDeviceIds()){
            InputDevice d=im.getInputDevice(id);
            if(d!=null&&list.length()<1400)list.append(d.getId()).append(':').append(d.getName())
                .append(':').append(d.getVendorId()).append('/').append(d.getProductId()).append(':')
                .append(Integer.toHexString(d.getSources())).append(';');
        }
        result.putString("input_manager_inventory",list.toString());
    }
    private void differential(InputManager im)throws Exception{
        // Same payload except ABS vs no ABS or BT vs USB. No result downgrades the full test.
        open(3,layout(3,"bluetooth",false));
        open(4,layout(4,"usb",true));
        open(5,layout(5,"usb",false));
        long stop=SystemClock.uptimeMillis()+15000;
        do{
            if((synced(3)||out[3].ended)&&(synced(4)||out[4].ended)&&(synced(5)||out[5].ended))break;
            SystemClock.sleep(150);
        }while(SystemClock.uptimeMillis()<stop);
        SystemClock.sleep(750);
    }
    private void send(int slot,int type,int code,int value)throws Exception{
        write(slot,"{\"command\":\"inject\",\"id\":1,\"events\":["+type+","+code+","+value+",0,0,0]}");
    }
    private void remove(int slot)throws Exception{
        if(writers[slot]!=null){writers[slot].close();writers[slot]=null;}
    }
    private InputDevice lookup(InputManager im,int slot) {
        for(int id:im.getInputDeviceIds()){
            InputDevice d=im.getInputDevice(id);
            if(d!=null&&(PREFIX+slot).equals(d.getName())&&d.getVendorId()==4660&&d.getProductId()==21504+slot)return d;
        }
        return null;
    }
    private void check(InputState state,int mask,String reason){await(reason,()->state.held()==mask);}
    private void trace(String value){
        dispatch.add(SystemClock.uptimeMillis()+":"+value);
        while(dispatch.size()>24)dispatch.poll();
    }
    private void watchRealWindow(DirectActivity a,InputState state){
        runOnMainSync(()->{
            Window window=a.getWindow();
            observedCallback=window.getCallback();
            Window.Callback original=observedCallback;
            require(original!=null,"Player window has no real callback");
            window.setCallback((Window.Callback)Proxy.newProxyInstance(getClass().getClassLoader(),
                new Class<?>[]{Window.Callback.class},(proxy,method,args)->{
                    boolean key="dispatchKeyEvent".equals(method.getName())&&args!=null&&args[0] instanceof KeyEvent;
                    KeyEvent input=key?(KeyEvent)args[0]:null;
                    int before=key?state.held():0;
                    final Object handled;
                    try{handled=method.invoke(original,args);}
                    catch(InvocationTargetException failure){throw failure.getCause();}
                    if(key)trace("key id="+input.getDeviceId()+" source=0x"+Integer.toHexString(input.getSource())
                        +" scan="+input.getScanCode()+" code="+input.getKeyCode()+" action="+input.getAction()
                        +" handled="+handled+" focus="+a.hasWindowFocus()+" held="+before+"→"+state.held());
                    else if("onWindowFocusChanged".equals(method.getName()))
                        trace("focus="+args[0]+" held="+state.held());
                    return handled;
                }));
        });
    }
    private void waitPlayerFocus(DirectActivity a){
        await("real Player window focus before first gamepad key",()->{
            boolean[] focus={false};runOnMainSync(()->focus[0]=a.hasWindowFocus());return focus[0];
        });
    }
    private void firstPadDown(DirectActivity a,InputDevice pad,InputState state)throws Exception{
        waitPlayerFocus(a);
        boolean[] keys=pad.hasKeys(KeyEvent.KEYCODE_BUTTON_A,KeyEvent.KEYCODE_BUTTON_B);
        require(keys.length==2&&keys[0]&&keys[1],"Android key layout did not offer BUTTON_A and BUTTON_B");
        // Follow AOSP's updateTimeBase recommendation for a new command stage.
        write(0,"{\"command\":\"updateTimeBase\",\"id\":1}");
        send(0,EV_KEY,BTN_SOUTH,1);
        write(0,"{\"command\":\"sync\",\"id\":1,\"syncToken\":\"maker-first-pad-down\"}");
        long stop=SystemClock.uptimeMillis()+24000;
        while(!(firstPadAck=out[0].data().contains("\"maker-first-pad-down\""))
            &&!out[0].ended&&SystemClock.uptimeMillis()<stop)SystemClock.sleep(120);
        require(firstPadAck,"shell uinput did not acknowledge BTN_SOUTH+SYN_REPORT");
        phase("stock guest acknowledged first gamepad A down; waiting for Window dispatch/Player");
        check(state,A,"native dispatch gamepad A down after uinput ACK and actual focus");
    }
    private static String text(CharSequence chars){return chars==null?"":chars.toString();}
    private AccessibilityNodeInfo node(String expected){
        AccessibilityNodeInfo root=getUiAutomation().getRootInActiveWindow();
        if(root==null||!PKG.equals(text(root.getPackageName())))return null;
        for(AccessibilityNodeInfo n:root.findAccessibilityNodeInfosByText(expected)){
            String label=text(n.getText());
            if(n.isVisibleToUser()&&PKG.equals(text(n.getPackageName()))
                &&(label.equals(expected)||label.startsWith(expected+"\n")
                    ||expected.equals(text(n.getContentDescription()))))return n;
        }
        return null;
    }
    private void tap(float x,float y){
        long at=SystemClock.uptimeMillis();
        for(int action:new int[]{MotionEvent.ACTION_DOWN,MotionEvent.ACTION_UP}){
            MotionEvent e=MotionEvent.obtain(at,SystemClock.uptimeMillis(),action,x,y,0);
            e.setSource(InputDevice.SOURCE_TOUCHSCREEN);
            try{sendPointerSync(e);}finally{e.recycle();}
        }
    }
    private void tapLabel(String label){
        await("visible Player action "+label,()->node(label)!=null);
        AccessibilityNodeInfo n=node(label);
        require(n!=null&&n.isEnabled(),"stale or disabled action "+label);
        Rect b=new Rect();n.getBoundsInScreen(b);
        require(!b.isEmpty(),"invalid bounds for "+label);
        tap(b.centerX(),b.centerY());
    }
    private void openPadMenu(DirectActivity a)throws Exception{
        Field display=DirectActivity.class.getDeclaredField("display");
        display.setAccessible(true);
        final float[] screen=new float[2];
        runOnMainSync(()->{
            try{
                View view=(View)display.get(a);
                require(a.hasWindowFocus()&&view.isShown(),"Player is not foreground");
                ToolbarGeometry toolbar=new ToolbarGeometry(view.getWidth(),view.getHeight(),
                    a.getResources().getDisplayMetrics().density,true);
                int[] origin=new int[2];view.getLocationOnScreen(origin);
                require(toolbar.hit>0,"toolbar not laid out");
                screen[0]=origin[0]+toolbar.x(0);screen[1]=origin[1]+toolbar.centerY;
            }catch(IllegalAccessException bad){throw new AssertionError(bad);}
        });
        tap(screen[0],screen[1]);
        tapLabel("Mandos y accesorios");
        tapLabel("Mando físico");
        await("live gamepad menu",()->node("Reconocidos por Android")!=null);
    }
    private void verifyMenu(DirectActivity a,InputManager im,InputState state)throws Exception{
        remove(1);await("second pad removed before opening menu",()->lookup(im,1)==null);
        openPadMenu(a);
        await("empty HID state",()->node("Ningún mando detectado")!=null);
        keyboard();
        available(im,2,"keyboard while menu open");
        require(node(PREFIX+"2")==null&&node("Ningún mando detectado")!=null,"keyboard surfaced as gamepad");
        remove(2);await("keyboard detached",()->lookup(im,2)==null);
        register(0);available(im,0,"Bluetooth-labelled pad while menu open");await("Bluetooth-labelled HID appears in open Player menu",()->node(PREFIX+"0")!=null);
        register(1);available(im,1,"USB-labelled pad while menu open");await("USB-labelled HID appears beside first pad",()->node(PREFIX+"1")!=null&&node(PREFIX+"0")!=null);
        tapLabel("Cerrar Mando físico");
        await("Player focus after closing menu",()->{
            boolean[] yes={false};runOnMainSync(()->yes[0]=a.hasWindowFocus());return yes[0];
        });
        send(1,EV_KEY,BTN_SOUTH,1);check(state,A,"recent-use device actual button");
        send(1,EV_KEY,BTN_SOUTH,0);check(state,0,"recent-use device release");
        openPadMenu(a);
        await("only last used pad is marked",()->{
            AccessibilityNodeInfo first=node(PREFIX+"0"),last=node(PREFIX+"1");
            return first!=null&&last!=null&&!text(first.getText()).contains("Último usado")
                &&text(last.getText()).contains("Último usado");
        });
        remove(0);
        await("live removal keeps other pad visible",()->node(PREFIX+"0")==null&&node(PREFIX+"1")!=null);
        remove(1);
        await("live final removal restores empty state",()->node(PREFIX+"1")==null&&node("Ningún mando detectado")!=null);
    }
    private void phase(String value){Bundle progress=new Bundle();progress.putString("maker_gamepad_stage",value);sendStatus(1,progress);}
    private void verify(DirectActivity a)throws Exception{
        Field input=DirectActivity.class.getDeclaredField("input");input.setAccessible(true);
        Field core=DirectActivity.class.getDeclaredField("core");core.setAccessible(true);
        InputState state=(InputState)input.get(a);
        InputManager im=a.getSystemService(InputManager.class);
        watchPublicInputManager(im);
        watchRealWindow(a,state);
        await("real Player initial focus and initialized native core",()->{
            final boolean[] active={false};
            runOnMainSync(()->{try{active[0]=a.hasWindowFocus()&&core.getLong(a)!=0;}
                catch(IllegalAccessException e){throw new AssertionError(e);}});
            return active[0];
        });
        phase("real Player opened");
        keyboard();
        available(im,2,"keyboard registration control");
        InputDevice keys=lookup(im,2);
        require(keys.supportsSource(InputDevice.SOURCE_KEYBOARD)
            &&!keys.supportsSource(InputDevice.SOURCE_GAMEPAD)
            &&!keys.supportsSource(InputDevice.SOURCE_JOYSTICK),"keyboard is not an Android gamepad");
        send(2,EV_KEY,45,1);check(state,A,"keyboard X retains deliberate keyboard fallback");
        send(2,EV_KEY,45,0);check(state,0,"keyboard X fallback releases");
        remove(2);await("keyboard removal",()->lookup(im,2)==null);
        register(0);
        phase("guest keyboard input and detach passed");
        try{available(im,0,"full Bluetooth-labelled evdev registration");}
        catch(AssertionError failed){
            phase("distinguishing Bluetooth bus from EV_ABS registration");
            try{differential(im);}catch(Exception diagnostics){failed.addSuppressed(diagnostics);}
            throw failed;
        }
        InputDevice pad=lookup(im,0);
        require(pad.supportsSource(InputDevice.SOURCE_GAMEPAD)&&pad.supportsSource(InputDevice.SOURCE_JOYSTICK),"actual Android source classification");
        for(int axis:new int[]{MotionEvent.AXIS_X,MotionEvent.AXIS_Y,MotionEvent.AXIS_HAT_X,MotionEvent.AXIS_HAT_Y})
            require(pad.getMotionRange(axis,InputDevice.SOURCE_JOYSTICK)!=null,"actual Android motion range "+axis);
        firstPadDown(a,pad,state);
        send(0,EV_KEY,BTN_SOUTH,0);check(state,0,"native dispatch gamepad A up");
        send(0,EV_ABS,ABS_X,100);check(state,RIGHT,"X positive");
        send(0,EV_ABS,ABS_Y,-100);check(state,RIGHT|UP,"XY diagonals");
        send(0,EV_ABS,ABS_HAT0X,-1);check(state,UP,"opposite hat and stick cancel horizontally");
        send(0,EV_ABS,ABS_HAT0X,0);check(state,RIGHT|UP,"hat release restores stick");
        send(0,EV_ABS,ABS_X,0);check(state,UP,"X center");
        send(0,EV_ABS,ABS_Y,0);check(state,0,"Y center");
        send(0,EV_ABS,ABS_X,8);SystemClock.sleep(250);
        require(state.held()==0,"inside physical dead zone");
        send(0,EV_ABS,ABS_X,0);

        register(1);
        available(im,1,"second USB-labelled Android device");
        send(1,EV_KEY,BTN_EAST,1);check(state,B,"gamepad B down on second pad");
        send(0,EV_KEY,BTN_SOUTH,1);check(state,A|B,"two devices preserve independent holds");
        remove(0);await("actual Android device removal",()->lookup(im,0)==null);
        check(state,B,"removal clears only the departed controller");
        final AlertDialog[] modal={null};
        runOnMainSync(()->modal[0]=new AlertDialog.Builder(a).setMessage("QA focus owner").show());
        check(state,0,"real window focus loss clears remaining control");
        runOnMainSync(modal[0]::dismiss);
        await("real Player regained focus",()->{
            final boolean[] focused={false};runOnMainSync(()->focused[0]=a.hasWindowFocus());return focused[0];
        });
        require(state.held()==0,"old holds do not resurrect on refocus");
        send(1,EV_KEY,BTN_EAST,0);
        send(1,EV_KEY,BTN_SOUTH,1);check(state,A,"fresh input after focus returns");
        send(1,EV_KEY,BTN_SOUTH,0);check(state,0,"fresh release after refocus");
        phase("real event dispatch passed; checking Player menu");
        verifyMenu(a,im,state);
    }
    @Override public void onCreate(Bundle args){super.onCreate(args);start();}
    @Override public void onStart(){
        Bundle result=new Bundle();int status=0;
        DirectActivity a=null;
        try{
            a=(DirectActivity)startActivitySync(new Intent(getTargetContext(),DirectActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            verify(a);result.putString("maker_gamepad","MAKER_GAMEPAD_EVDEV_MENU_AOSP_OK");status=-1;
        }catch(Throwable t){
            result.putString("maker_gamepad_error",android.util.Log.getStackTraceString(t));
            if(a!=null)describe(a.getSystemService(InputManager.class),result);
            result.putString("android_window_dispatch","firstPadAcknowledged="+firstPadAck+" "+dispatch);
        }
        finally{
            for(int i=0;i<writers.length;i++)try{remove(i);}catch(Exception ignored){}
            if(inputObserver!=null)observedManager.unregisterInputDeviceListener(inputObserver);
            if(inputObserverThread!=null)inputObserverThread.quitSafely();
            if(a!=null){DirectActivity close=a;runOnMainSync(()->{
                if(observedCallback!=null)close.getWindow().setCallback(observedCallback);
                close.finish();
            });}
            finish(status,result);
        }
    }
}
