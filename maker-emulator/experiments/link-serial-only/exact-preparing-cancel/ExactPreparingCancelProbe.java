package com.gitsnup.mgbaandroid;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.Instrumentation;
import android.content.Intent;
import android.os.Bundle;
import android.widget.Button;
import java.lang.reflect.Constructor;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.net.InetAddress;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

public final class ExactPreparingCancelProbe extends Instrumentation {
    private static final String PKG="app.gbamaker.exactlancancellab";
    public static final class Host extends Activity {}
    private interface Checked { void run() throws Exception; }
    private static final class NoPeer implements DirectLanPanel.Peer {
        public void paired(int role,DirectLanWire wire){throw new AssertionError("network executor escaped fixture");}
        public void stopped(){throw new AssertionError("a channel was unexpectedly active");}
        public boolean leftByUser(){throw new AssertionError("a channel was unexpectedly active");}
    }
    private static void require(boolean condition,String message){
        if(!condition) throw new AssertionError(message);
    }
    private static Field field(Class<?> owner,String name) throws Exception {
        Field f=owner.getDeclaredField(name);
        f.setAccessible(true); return f;
    }
    private void onMain(Checked c) throws Exception{
        AtomicReference<Throwable> failure=new AtomicReference<>();
        runOnMainSync(()->{
            try{c.run();}catch(Throwable t){failure.set(t);}
        });
        if(failure.get()!=null)throw new AssertionError("main thread fixture",failure.get());
    }
    private static final class Pending {
        final Object attempt;
        final AlertDialog dialog;
        final Button negative;
        final Field cancelled;
        Pending(Object attempt,AlertDialog dialog) throws Exception {
            this.attempt=attempt;this.dialog=dialog;
            negative=dialog.getButton(AlertDialog.BUTTON_NEGATIVE);
            cancelled=field(attempt.getClass(),"cancelled");
            require(negative!=null&&dialog.isShowing()&&!cancelled.getBoolean(attempt),"pending production dialog not live");
        }
    }
    private static final class Fixture {
        final DirectLanPanel panel;
        final Field attempt=field(DirectLanPanel.class,"attempt");
        final Field dialog=field(DirectLanPanel.class,"dialog");
        final Field channel=field(DirectLanPanel.class,"channel");
        final ThreadPoolExecutor worker;
        final CountDownLatch workerStarted=new CountDownLatch(1),releaseWorker=new CountDownLatch(1);
        final Object endpoint;
        final Method begin;
        Fixture(Activity activity) throws Exception {
            panel=new DirectLanPanel(activity,new NoPeer(),()->true,()->{throw new AssertionError("unexpected revoke");});
            worker=(ThreadPoolExecutor)field(DirectLanPanel.class,"work").get(panel);
            Class<?> local=Class.forName(DirectLanPanel.class.getName()+"$Local");
            Constructor<?> ctor=local.getDeclaredConstructor(android.net.Network.class,InetAddress.class,int.class);
            ctor.setAccessible(true);
            endpoint=ctor.newInstance(null,InetAddress.getByAddress(new byte[]{127,0,0,1}),8);
            begin=DirectLanPanel.class.getDeclaredMethod("begin",local,DirectLanTls.Invite.class);
            begin.setAccessible(true);
            // Queue the actual production network Runnable behind a test latch.
            // It cannot be taken: we remove it on the UI thread before releasing.
            worker.execute(()->{
                workerStarted.countDown();
                try{releaseWorker.await();}catch(InterruptedException expected){Thread.currentThread().interrupt();}
            });
        }
        Pending open() throws Exception {
            require(worker.getQueue().isEmpty()&&attempt.get(panel)==null,"invalid prepare fixture state");
            begin.invoke(panel,endpoint,null);
            Object pending=attempt.get(panel);
            AlertDialog showing=(AlertDialog)dialog.get(panel);
            require(pending!=null&&showing!=null&&channel.get(panel)==null,"production begin did not stage one pending dialog");
            require(worker.getQueue().size()==1,"expected one parked network job; nothing may connect");
            return new Pending(pending,showing);
        }
        void live(Pending p) throws Exception{
            require(attempt.get(panel)==p.attempt&&dialog.get(panel)==p.dialog&&p.dialog.isShowing()
                &&!p.cancelled.getBoolean(p.attempt)&&channel.get(panel)==null&&worker.getQueue().size()==1,
                "retired callback interrupted or replaced the newer pending attempt");
        }
        void retired(Pending p) throws Exception{
            require(attempt.get(panel)==null&&dialog.get(panel)==null&&!p.dialog.isShowing()
                &&p.cancelled.getBoolean(p.attempt)&&channel.get(panel)==null,
                "current cancellation did not retire the production attempt");
            require(worker.getQueue().size()==1&&worker.getQueue().poll()!=null,"lost parked transport job");
        }
        void close(){
            worker.getQueue().clear();
            panel.destroy(); releaseWorker.countDown();
        }
    }
    private void verify(Fixture f,boolean cancelEvent) throws Exception{
        Pending[] pair=new Pending[2];
        onMain(()->{
            pair[0]=f.open(); f.panel.stop(); f.retired(pair[0]);
            pair[1]=f.open(); f.live(pair[1]);
            require(pair[0].dialog!=pair[1].dialog&&pair[0].attempt!=pair[1].attempt,"replacement reused identity");
            if(cancelEvent)pair[0].dialog.cancel();
            else require(pair[0].negative.performClick(),"retired negative was not dispatched");
        });
        // Drain framework listener messages, rather than calling a hand-copied guard.
        waitForIdleSync();
        onMain(()->{
            f.live(pair[1]);
            if(cancelEvent)pair[1].dialog.cancel();
            else require(pair[1].negative.performClick(),"current negative was not dispatched");
        });
        waitForIdleSync();
        onMain(()->f.retired(pair[1]));
    }
    @Override public void onCreate(Bundle args){super.onCreate(args);start();}
    @Override public void onStart(){
        Bundle out=new Bundle();
        Fixture[] fixture=new Fixture[1]; int result=Activity.RESULT_CANCELED;
        try{
            Activity host=startActivitySync(new Intent().setClassName(PKG,Host.class.getName())
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            waitForIdleSync();
            onMain(()->fixture[0]=new Fixture(host));
            require(fixture[0].workerStarted.await(5,TimeUnit.SECONDS),"preparation worker did not park");
            verify(fixture[0],false);
            verify(fixture[0],true);
            out.putString("link_exact_preparing_cancel","LINK_EXACT_PREPARING_CANCEL_OK");
            result=Activity.RESULT_OK;
        }catch(Throwable t){
            android.util.Log.e("MakerExactCancel","instrumentation failed",t);
            out.putString("link_exact_preparing_error",t.toString());
        }finally{
            try{if(fixture[0]!=null)onMain(fixture[0]::close);}catch(Throwable t){
                out.clear();out.putString("link_exact_preparing_error","cleanup: "+t);result=Activity.RESULT_CANCELED;
            }
        }
        finish(result,out);
    }
}
