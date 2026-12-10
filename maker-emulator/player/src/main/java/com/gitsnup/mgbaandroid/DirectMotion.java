package com.gitsnup.mgbaandroid;

import android.app.AlertDialog;
import android.content.Context;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.Handler;
import android.os.SystemClock;
import android.widget.LinearLayout;
import android.widget.SeekBar;
import android.widget.TextView;
import android.widget.Toast;
import java.util.function.LongSupplier;

/** Device motion is opt-in per Player session; only the emulation owner calls JNI. */
final class DirectMotion implements SensorEventListener {
    private final DirectActivity activity;
    private final SensorManager sensors;
    private final Sensor tilt,gyro;
    private boolean active,registered,configured,virtual;
    private boolean tiltCalibrated,gyroCalibrated;
    private int selectedKind, rotation=-1;
    private float zeroX,zeroY,zeroZ;
    private int manualX,manualY,manualZ;
    private int lastX,lastY,lastZ; // owner thread only
    private static final class Sample {
        final int x,y,z;
        final long time;
        Sample(int x,int y,int z,long t){this.x=x;this.y=y;this.z=z;time=t;}
    }
    private static final Sample NEUTRAL=new Sample(0,0,0,0);
    private volatile Sample latestTilt=NEUTRAL,latestGyro=NEUTRAL,manual;
    private static native int kind(long core);
    private static native int submit(long core,int x,int y,int z);

    DirectMotion(DirectActivity activity){
        this.activity=activity;
        sensors=(SensorManager)activity.getSystemService(Context.SENSOR_SERVICE);
        tilt=sensors==null?null:sensors.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
        gyro=sensors==null?null:sensors.getDefaultSensor(Sensor.TYPE_GYROSCOPE);
    }
    void running(boolean run){
        active=run;
        latestTilt=latestGyro=NEUTRAL;
        tiltCalibrated=gyroCalibrated=false;
        if(!run)manualX=manualY=manualZ=0;
        emitManual();
        syncSubscription();
    }
    @SuppressWarnings("deprecation")
    @Override public void onSensorChanged(SensorEvent e){
        if(!configured || !active || virtual || e.values.length<3)return;
        int r=activity.getWindowManager().getDefaultDisplay().getRotation();
        if(rotation!=r){rotation=r;tiltCalibrated=gyroCalibrated=false;latestTilt=latestGyro=NEUTRAL;}
        float x=MotionSample.screenX(e.values[0],e.values[1],r);
        float y=MotionSample.screenY(e.values[0],e.values[1],r);
        float z=e.values[2];
        if(!Float.isFinite(x)||!Float.isFinite(y)||!Float.isFinite(z))return;
        // The pin's recognized games select one sensor. Do not mix stale samples.
        if(e.sensor==tilt && (selectedKind&MotionSample.TILT)!=0){
            if(!tiltCalibrated){zeroX=x;zeroY=y;tiltCalibrated=true;}
            latestTilt=new Sample(MotionSample.scale(x,zeroX,MotionSample.GRAVITY),
                MotionSample.scale(y,zeroY,MotionSample.GRAVITY),0,e.timestamp);
        }else if(e.sensor==gyro && (selectedKind&MotionSample.GYRO)!=0){
            if(!gyroCalibrated){zeroZ=z;gyroCalibrated=true;}
            latestGyro=new Sample(0,0,MotionSample.scale(z,zeroZ,MotionSample.GYRO_FULL_SCALE),e.timestamp);
        }
    }
    @Override public void onAccuracyChanged(Sensor s,int accuracy){
        if(accuracy==SensorManager.SENSOR_STATUS_UNRELIABLE){
            if(s==tilt)latestTilt=NEUTRAL;
            if(s==gyro)latestGyro=NEUTRAL;
        }
    }
    void ownerFrame(long core){
        if(core==0)return;
        Sample m=manual;
        long now=SystemClock.elapsedRealtimeNanos();
        Sample t=m!=null?m:latestTilt, g=m!=null?m:latestGyro;
        int x=m!=null||MotionSample.fresh(now,t.time)?t.x:0;
        int y=m!=null||MotionSample.fresh(now,t.time)?t.y:0;
        int z=m!=null||MotionSample.fresh(now,g.time)?g.z:0;
        if(x!=lastX||y!=lastY||z!=lastZ){
            submit(core,x,y,z);
            lastX=x;lastY=y;lastZ=z;
        }
    }
    void offer(Handler queue, LongSupplier core){
        queue.post(()->{
            int supports=kind(core.getAsLong());
            activity.runOnUiThread(()->{
                if(activity.isDestroyed()||activity.isFinishing())return;
                if(supports==0){notice("El cartucho no usa sensores de movimiento compatibles.");return;}
                selectedKind=supports;
                boolean physical=supports==MotionSample.TILT&&tilt!=null ||
                                 supports==MotionSample.GYRO&&gyro!=null;
                String[] choices=physical?new String[]{"Activar sensor y centrar","Control virtual","Desactivar"}:
                    new String[]{"Control virtual","Desactivar"};
                new AlertDialog.Builder(activity).setTitle(physical?"Movimiento del cartucho":
                    "Sin sensor físico compatible")
                    .setItems(choices,(d,w)->{
                        if(physical&&w==0){configure(false);if(registered)notice("Mantén el teléfono quieto para centrar.");}
                        else if(w==(physical?1:0)){configure(true);showVirtual();}
                        else {configured=false;latestTilt=latestGyro=NEUTRAL;emitManual();syncSubscription();}
                    }).setNegativeButton("Volver",null).show();
            });
        });
    }
    private void configure(boolean virtual){
        configured=true;this.virtual=virtual;tiltCalibrated=gyroCalibrated=false;
        latestTilt=latestGyro=NEUTRAL;
        emitManual();syncSubscription();
    }
    private void syncSubscription(){
        if(sensors==null)return;
        if(registered){sensors.unregisterListener(this);registered=false;}
        if(configured&&active&&!virtual){
            Sensor hardware=selectedKind==MotionSample.TILT?tilt:gyro;
            if(hardware!=null)registered=sensors.registerListener(this,hardware,SensorManager.SENSOR_DELAY_GAME);
            if(!registered){virtual=true;emitManual();notice("Sensor no disponible. Usa Control virtual.");}
        }
    }
    private void emitManual(){manual=active&&virtual&&configured?new Sample(manualX,manualY,manualZ,0):null;}
    private interface Adjustment { void change(int v); }
    private void slider(LinearLayout parent,String label,int value,Adjustment target){
        TextView text=new TextView(activity);text.setText(label);parent.addView(text);
        SeekBar seek=new SeekBar(activity);seek.setMax(768);seek.setProgress(value+384);parent.addView(seek);
        seek.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener(){
            @Override public void onProgressChanged(SeekBar bar,int p,boolean user){
                if(user){target.change(p-384);emitManual();}
            }
            @Override public void onStartTrackingTouch(SeekBar bar){}
            @Override public void onStopTrackingTouch(SeekBar bar){}
        });
    }
    private void showVirtual(){
        LinearLayout layout=new LinearLayout(activity);layout.setOrientation(LinearLayout.VERTICAL);
        if((selectedKind&MotionSample.TILT)!=0){
            slider(layout,"Inclinación horizontal",manualX,v->manualX=v);
            slider(layout,"Inclinación vertical",manualY,v->manualY=v);
        }
        if((selectedKind&MotionSample.GYRO)!=0)slider(layout,"Giro",manualZ,v->manualZ=v);
        new AlertDialog.Builder(activity).setTitle("Movimiento virtual").setView(layout)
            .setNeutralButton("Centrar",(d,w)->{manualX=manualY=manualZ=0;emitManual();})
            .setPositiveButton("Listo",null).show();
    }
    private void notice(String text){Toast.makeText(activity,text,Toast.LENGTH_SHORT).show();}
}
