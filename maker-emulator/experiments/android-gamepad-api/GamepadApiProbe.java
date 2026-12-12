package com.gitsnup.mgbaandroid;

import android.app.AlertDialog;
import android.app.Instrumentation;
import android.content.Intent;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.MotionEvent;
import java.lang.reflect.Field;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.BooleanSupplier;

/** Intentionally synthetic Android events at the real Player Window boundary. No InputReader proof. */
public final class GamepadApiProbe extends Instrumentation {
    private static final int FIRST=20_501,SECOND=20_502;
    private interface Checked{void run()throws Exception;}
    private void need(boolean yes,String message){if(!yes)throw new AssertionError(message);}
    private void main(Checked c)throws Exception{
        AtomicReference<Throwable> fail=new AtomicReference<>();
        runOnMainSync(()->{try{c.run();}catch(Throwable t){fail.set(t);}});
        if(fail.get()!=null)throw new AssertionError(fail.get().toString(),fail.get());
    }
    private void await(String label,BooleanSupplier p){
        long deadline=SystemClock.uptimeMillis()+20000;
        do{if(p.getAsBoolean())return;SystemClock.sleep(150);}while(SystemClock.uptimeMillis()<deadline);
        throw new AssertionError(label);
    }
    private void focus(DirectActivity a,boolean expected){
        await("actual Android window focus="+expected,()->{
            boolean[] now={false};runOnMainSync(()->now[0]=a.hasWindowFocus());return now[0]==expected;
        });
    }
    private boolean key(DirectActivity a,int id,int action,int code,int flags){
        long time=SystemClock.uptimeMillis();
        KeyEvent e=new KeyEvent(time,time,action,code,0,0,id,0,flags,InputDevice.SOURCE_GAMEPAD);
        return a.getWindow().getCallback().dispatchKeyEvent(e);
    }
    private MotionEvent joystick(int source){
        MotionEvent.PointerProperties id=new MotionEvent.PointerProperties();
        id.id=0;id.toolType=MotionEvent.TOOL_TYPE_UNKNOWN;
        MotionEvent.PointerCoords coords=new MotionEvent.PointerCoords();
        coords.setAxisValue(MotionEvent.AXIS_X,0.99f);
        coords.setAxisValue(MotionEvent.AXIS_Y,-0.99f);
        coords.setAxisValue(MotionEvent.AXIS_HAT_X,1);
        coords.setAxisValue(MotionEvent.AXIS_HAT_Y,-1);
        long time=SystemClock.uptimeMillis();
        return MotionEvent.obtain(time,time,MotionEvent.ACTION_MOVE,1,
            new MotionEvent.PointerProperties[]{id},new MotionEvent.PointerCoords[]{coords},
            0,0,1,1,FIRST,0,source,0);
    }
    private void verify(DirectActivity a)throws Exception{
        Field input=DirectActivity.class.getDeclaredField("input");input.setAccessible(true);
        Field core=DirectActivity.class.getDeclaredField("core");core.setAccessible(true);
        InputState state=(InputState)input.get(a);
        await("real Player opened its authored cartridge",()->{
            boolean[] open={false};runOnMainSync(()->{try{open[0]=core.getLong(a)!=0;}
                catch(IllegalAccessException e){throw new AssertionError(e);}});return open[0];
        });
        focus(a,true);
        main(()->{
            need(InputDevice.getDevice(FIRST)==null&&InputDevice.getDevice(SECOND)==null,"fixture IDs not synthetic");
            need(key(a,FIRST,KeyEvent.ACTION_DOWN,KeyEvent.KEYCODE_BUTTON_A,0)&&state.held()==InputState.A,"synthetic A");
            need(key(a,SECOND,KeyEvent.ACTION_DOWN,KeyEvent.KEYCODE_BUTTON_B,0)
                &&state.held()==(InputState.A|InputState.B),"independent synthetic controller IDs");
            need(key(a,FIRST,KeyEvent.ACTION_UP,KeyEvent.KEYCODE_BUTTON_A,KeyEvent.FLAG_CANCELED)
                &&state.held()==InputState.B,"canceled A release clears only own source");
            MotionEvent event=joystick(InputDevice.SOURCE_JOYSTICK);
            try{
                need(event.getDevice()==null&&event.getAxisValue(MotionEvent.AXIS_X)>.9f,"missing intended synthetic axes");
                need(a.getWindow().getCallback().dispatchGenericMotionEvent(event)&&state.held()==InputState.B,
                    "joystick lacking a real device/range must stay neutral; B survives");
            }finally{event.recycle();}
            MotionEvent unrelated=joystick(InputDevice.SOURCE_TOUCHPAD);
            try{
                a.getWindow().getCallback().dispatchGenericMotionEvent(unrelated);
                need(state.held()==InputState.B,"non-joystick axes changed gameplay");
            }finally{unrelated.recycle();}
        });
        AlertDialog[] modal={null};
        main(()->modal[0]=new AlertDialog.Builder(a).setTitle("QA real focus transfer")
            .setMessage("Another Android window owns input.").setPositiveButton("Cerrar",null).show());
        focus(a,false);
        main(()->need(state.held()==0,"real focus loss did not clear synthetic holds"));
        main(modal[0]::dismiss);
        focus(a,true);
        main(()->{
            need(state.held()==0,"old hold resurrected after refocus");
            need(key(a,SECOND,KeyEvent.ACTION_DOWN,KeyEvent.KEYCODE_BUTTON_B,0)&&state.held()==InputState.B,"fresh press");
            need(key(a,SECOND,KeyEvent.ACTION_UP,KeyEvent.KEYCODE_BUTTON_B,0)&&state.held()==0,"fresh release");
        });
    }
    @Override public void onCreate(Bundle b){super.onCreate(b);start();}
    @Override public void onStart(){
        Bundle result=new Bundle();int code=0;DirectActivity a=null;
        try{
            a=(DirectActivity)startActivitySync(new Intent(getTargetContext(),DirectActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            verify(a);result.putString("maker_gamepad_api","MAKER_GAMEPAD_WINDOW_API_AOSP_OK");code=-1;
        }catch(Throwable t){result.putString("maker_gamepad_api_error",android.util.Log.getStackTraceString(t));}
        finally{
            if(a!=null){DirectActivity closing=a;runOnMainSync(closing::finish);}
            finish(code,result);
        }
    }
}
