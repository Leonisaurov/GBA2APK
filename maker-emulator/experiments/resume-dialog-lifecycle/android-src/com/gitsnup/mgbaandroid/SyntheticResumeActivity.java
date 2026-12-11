package com.gitsnup.mgbaandroid;

import android.app.Activity;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.atomic.AtomicInteger;

/** Standalone UI-only test app. The two endpoints are invented in memory. */
public final class SyntheticResumeActivity extends Activity {
    private static final String TAG="MakerResumeUiLab";
    private final Handler main=new Handler(Looper.getMainLooper());
    private final HandlerThread coreThread=new HandlerThread("MakerLabCore");
    private final ExecutorService network=Executors.newSingleThreadExecutor();
    private PlayerResumeFlow<Proof> controller;
    private TextView status;
    private Handler core;
    private volatile Probe current;
    private boolean active;
    private final Runnable expiration=new Runnable(){
        public void run(){
            if(!active)return;
            controller.expire();
            main.postDelayed(this,100);
        }
    };
    @Override public void onCreate(Bundle state){
        super.onCreate(state);
        coreThread.start();
        core=new Handler(coreThread.getLooper());
        controller=new PlayerResumeFlow<>(new DirectBattleResumeUi(this),main::post,core::post,task->{
            try{network.execute(task);return true;}
            catch(RejectedExecutionException denied){return false;}
        },SystemClock::elapsedRealtime);
        ScrollView page=new ScrollView(this);
        LinearLayout column=new LinearLayout(this);
        column.setOrientation(LinearLayout.VERTICAL);column.setPadding(20,24,20,24);
        page.addView(column);
        TextView title=new TextView(this);title.setText("Prueba de reanudación");title.setTextSize(22);
        column.addView(title);
        status=new TextView(this);status.setTextSize(16);status.setText("Esperando un caso");
        column.addView(status);
        addCase(column,"Caso compatible","matched",91,90,90,180,true);
        addCase(column,"Caso no coincide","mismatch",92,100,110,180,true);
        addCase(column,"Caso rechazo","refused",93,120,120,180,true);
        addCase(column,"Caso cancelado","cancel",94,130,130,22_000,true);
        addCase(column,"Caso segundo plano","background",95,140,140,22_000,true);
        addCase(column,"Caso no disponible","unavailable",96,150,150,180,false);
        setContentView(page);
    }

    private void addCase(LinearLayout column,String label,String id,int inputId,int wanted,int offered,
                         long delay,boolean available){
        Button button=new Button(this);
        button.setId(inputId);button.setAllCaps(false);button.setText(label);
        button.setOnClickListener(v->{
            Probe probe=new Probe(id,wanted,offered,delay);current=probe;render(probe);
            controller.offer(probe,SystemClock.elapsedRealtime()+60_000,available);
        });
        column.addView(button,new LinearLayout.LayoutParams(-1,-2));
    }

    @Override public void onResume(){
        super.onResume();active=true;main.post(expiration);
        Probe probe=current;
        if(probe!=null)render(probe);
    }

    @Override public void onPause(){
        active=false;main.removeCallbacks(expiration);
        controller.pause();
        Probe probe=current;
        if(probe!=null){probe.pauses.incrementAndGet();render(probe);}
        super.onPause();
    }

    @Override public void onDestroy(){
        controller.destroy();network.shutdownNow();coreThread.quitSafely();
        super.onDestroy();
    }

    private void render(Probe p){
        main.post(()->{
            if(current!=p||isFinishing()||isDestroyed())return;
            status.setText("QA "+p.id+" prepared="+p.prepared.get()+" started="+p.started.get()+
                " adopted="+p.adopted.get()+" freed="+p.freed.get()+" cancelled="+p.cancelled.get()+
                " paused="+p.pauses.get()+" closed="+p.closed.get());
        });
    }

    private final class Proof implements AutoCloseable {
        final Probe owner;
        private boolean released;
        Proof(Probe owner){this.owner=owner;}
        public synchronized void close(){
            if(released)throw new IllegalStateException("duplicate release");
            released=true;owner.freed.incrementAndGet();render(owner);
        }
    }
    private final class Probe implements PlayerResumeFlow.Endpoint<Proof> {
        final String id;
        final int wanted,offered;
        final long delay;
        final AtomicInteger prepared=new AtomicInteger(),started=new AtomicInteger(),adopted=new AtomicInteger(),
            freed=new AtomicInteger(),cancelled=new AtomicInteger(),pauses=new AtomicInteger(),closed=new AtomicInteger();
        Probe(String id,int wanted,int offered,long delay){
            this.id=id;this.wanted=wanted;this.offered=offered;this.delay=delay;
        }
        public PlayerResumeFlow.Attempt<Proof> prepare(boolean yes){
            verifyCore();prepared.incrementAndGet();render(this);
            return new PlayerResumeFlow.Attempt<Proof>(){
                public Proof connect(){
                    if(Looper.myLooper()==Looper.getMainLooper()||Looper.myLooper()==coreThread.getLooper())
                        throw new IllegalStateException("synthetic network on UI/Core");
                    started.incrementAndGet();Log.i(TAG,"Worker entered: "+id);render(Probe.this);
                    SystemClock.sleep(delay);
                    // Deliberately return after cancellation so the controller
                    // must close a stale result instead of adopting it.
                    return new Proof(Probe.this);
                }
                public void cancel(){cancelled.incrementAndGet();render(Probe.this);}
            };
        }
        public boolean adopt(PlayerResumeFlow.Attempt<Proof> attempt,Proof result){
            verifyCore();
            if(result.owner!=this||wanted!=offered)return false;
            adopted.incrementAndGet();render(this);return true;
        }
        public void closeGame(){verifyCore();closed.incrementAndGet();render(this);}
        private void verifyCore(){
            if(Looper.myLooper()!=coreThread.getLooper())throw new IllegalStateException("off core lane");
        }
    }
}
