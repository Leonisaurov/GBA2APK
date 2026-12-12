package com.gitsnup.mgbaandroid;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.Instrumentation;
import android.content.Intent;
import android.os.Bundle;
import android.widget.Button;
import java.io.ByteArrayOutputStream;
import java.io.Closeable;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.PipedInputStream;
import java.io.PipedOutputStream;
import java.lang.reflect.Constructor;
import java.lang.reflect.Field;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

/** Test real framework dialog dispatch with owned in-memory cable streams; never starts TLS/networking. */
public final class ExactStatusHandoffProbe extends Instrumentation {
    private static final String PKG="app.gbamaker.exactlanstatuslab";
    private interface Checked {void run() throws Exception;}
    public static final class Host extends Activity {
        Fixture fixture;
        volatile boolean foreground;
        volatile CountDownLatch resumed=new CountDownLatch(1),paused=new CountDownLatch(1);
        @Override protected void onResume(){super.onResume();foreground=true;resumed.countDown();}
        @Override protected void onPause(){
            foreground=false;
            if(fixture!=null)fixture.panel.stop();
            paused.countDown();
            super.onPause();
        }
    }
    private static void require(boolean b,String m){if(!b)throw new AssertionError(m);}
    private static Field field(String name)throws Exception{
        Field f=DirectLanPanel.class.getDeclaredField(name);f.setAccessible(true);return f;
    }
    private void onMain(Checked c)throws Exception{
        AtomicReference<Throwable> failure=new AtomicReference<>();
        runOnMainSync(()->{try{c.run();}catch(Throwable t){failure.set(t);}});
        if(failure.get()!=null)throw new AssertionError("main-thread assertion: "+failure.get(),failure.get());
    }
    private Intent hostIntent(){return new Intent().setClassName(PKG,Host.class.getName())
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);}
    private static final class State {
        final DirectLanWire wire;
        final AlertDialog dialog;
        State(DirectLanWire w,AlertDialog d){wire=w;dialog=d;}
        void click(boolean disable){
            Button b=dialog.getButton(disable?AlertDialog.BUTTON_NEUTRAL:AlertDialog.BUTTON_POSITIVE);
            require(b!=null&&b.performClick(),"framework button did not enqueue its callback");
        }
    }
    private static final class Fixture implements DirectLanPanel.Peer {
        final Host host;
        final DirectLanPanel panel;
        final Field channel=field("channel"),dialog=field("dialog");
        boolean allowed=true;
        int left,stopped,disabled;
        Fixture(Host a)throws Exception{
            host=a;
            panel=new DirectLanPanel(a,this,()->allowed&&a.foreground,this::disable);
        }
        void disable(){disabled++;allowed=false;panel.stop();}
        @Override public void paired(int role,DirectLanWire wire){throw new AssertionError("unexpected network admission");}
        @Override public void stopped(){stopped++;}
        @Override public boolean leftByUser(){left++;return false;}
        State open(boolean newCable)throws Exception{
            if(newCable){
                require(channel.get(panel)==null,"foreground fixture already owns a cable");
                Constructor<DirectLanTls.AuthorizedStream> c=DirectLanTls.AuthorizedStream.class
                    .getDeclaredConstructor(InputStream.class,OutputStream.class,Closeable.class);
                c.setAccessible(true);
                PipedInputStream in=new PipedInputStream();
                PipedOutputStream keepOpen=new PipedOutputStream(in);
                try{
                    channel.set(panel,new DirectLanWire(c.newInstance(in,new ByteArrayOutputStream(),(Closeable)()->{
                        try{keepOpen.close();}finally{in.close();}
                    })));
                }catch(Exception | Error e){try{keepOpen.close();}finally{in.close();}throw e;}
            }
            DirectLanWire w=(DirectLanWire)channel.get(panel);
            require(w!=null&&!w.isClosed()&&host.foreground,"not a live foreground wire");
            panel.showMenu();
            AlertDialog d=(AlertDialog)dialog.get(panel);
            require(d!=null&&d.isShowing(),"production status dialog is not showing");
            return new State(w,d);
        }
        void current(State s,String label)throws Exception{
            require(allowed&&left==0&&disabled==0&&channel.get(panel)==s.wire
                &&dialog.get(panel)==s.dialog&&s.dialog.isShowing()&&!s.wire.isClosed(),label);
        }
    }
    private void verify(Host host,boolean background,boolean disable)throws Exception{
        State[] s=new State[2];
        Fixture[] f=new Fixture[1];
        try{
            onMain(()->{
                host.fixture=f[0]=new Fixture(host);
                s[0]=f[0].open(true);
                if(background){
                    host.paused=new CountDownLatch(1);
                    host.resumed=new CountDownLatch(1);
                    require(host.moveTaskToBack(true),"could not send the host task to background");
                }
            });
            if(background){
                require(host.paused.await(15,TimeUnit.SECONDS),"activity did not pause");
                onMain(()->require(!host.foreground&&!s[0].dialog.isShowing()&&s[0].wire.isClosed()&&f[0].stopped==1,
                    "Home did not retire the first channel and dialog"));
                getTargetContext().startActivity(hostIntent());
                require(host.resumed.await(15,TimeUnit.SECONDS),"activity did not return to foreground");
            }
            onMain(()->{
                s[1]=f[0].open(background);
                require(s[0].dialog!=s[1].dialog&&(s[0].wire!=s[1].wire)==background,"invalid replacement");
                s[0].click(disable);
            });
            waitForIdleSync();
            onMain(()->{
                f[0].current(s[1],background?"retired callback crossed Home":"retired callback crossed reopened status");
                s[1].click(disable);
            });
            waitForIdleSync();
            onMain(()->{
                require(f[0].channel.get(f[0].panel)==null&&s[1].wire.isClosed(),"current action did not close its cable");
                if(disable)require(!f[0].allowed&&f[0].disabled==1&&f[0].left==0,"current Disable did not revoke consent exactly once");
                else require(f[0].allowed&&f[0].disabled==0&&f[0].left==1,"current Disconnect did not request voluntary leave exactly once");
            });
        }finally{
            onMain(()->{if(f[0]!=null)f[0].panel.destroy();host.fixture=null;});
        }
    }
    @Override public void onCreate(Bundle args){super.onCreate(args);start();}
    @Override public void onStart(){
        Bundle out=new Bundle();
        Host host=null;int result=Activity.RESULT_CANCELED;
        try{
            host=(Host)startActivitySync(hostIntent());
            require(host.resumed.await(15,TimeUnit.SECONDS),"initial activity not resumed");
            for(boolean background:new boolean[]{false,true})for(boolean disable:new boolean[]{false,true})
                verify(host,background,disable);
            out.putString("link_exact_status_handoff","LINK_EXACT_STATUS_HANDOFF_OK");
            result=Activity.RESULT_OK;
        }catch(Throwable t){
            android.util.Log.e("MakerExactStatus","instrumentation failed",t);
            out.putString("link_exact_status_error",t.toString());
        }finally{
            if(host!=null){Host h=host;runOnMainSync(h::finish);}
        }
        finish(result,out);
    }
}
