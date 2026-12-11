package com.gitsnup.mgbaandroid;

import android.accessibilityservice.AccessibilityService;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.Instrumentation;
import android.content.Intent;
import android.os.Bundle;
import android.os.SystemClock;
import android.widget.Button;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.BooleanSupplier;

/** Only packaged by the separate disposable API-35 AOSP lifecycle runner. */
public final class RecoveryLifecycleProbe extends Instrumentation {
    private static final class DeniedChannel implements DirectLinkOwner.Channel {
        final AtomicBoolean closed=new AtomicBoolean();
        final AtomicInteger traffic=new AtomicInteger();
        public boolean send(DirectLinkOwner.Packet p){traffic.incrementAndGet();return false;}
        public DirectLinkOwner.Packet poll(){traffic.incrementAndGet();return null;}
        public boolean isClosed(){return closed.get();}
        public void close(){closed.set(true);}
    }
    @Override public void onCreate(Bundle args){super.onCreate(args);start();}
    private static void require(boolean good,String why){if(!good)throw new AssertionError(why);}
    private void eventually(BooleanSupplier test,long ms,String reason){
        long until=SystemClock.uptimeMillis()+ms;
        while(SystemClock.uptimeMillis()<until){
            AtomicBoolean ok=new AtomicBoolean();
            runOnMainSync(()->ok.set(test.getAsBoolean()));
            if(ok.get())return;
            SystemClock.sleep(30);
        }
        throw new AssertionError(reason);
    }
    private AlertDialog prompt(DirectActivity player,DeniedChannel c){
        runOnMainSync(()->player.labProbeStage(c));
        eventually(()->player.labProbeDialog()!=null&&player.labProbeDialog().isShowing()&&player.labProbeHeld(),
                   4000,"expected recovered-cable confirmation");
        AlertDialog[] dialog=new AlertDialog[1];
        runOnMainSync(()->{
            require(!c.closed.get()&&!player.labProbeCableStarted()&&c.traffic.get()==0,
                    "a prompt by itself must not start the cable");
            dialog[0]=player.labProbeDialog();
        });
        return dialog[0];
    }
    private void retired(DirectActivity player,DeniedChannel channel,AlertDialog stale){
        eventually(()->channel.closed.get()&&!player.labProbeHeld()&&!stale.isShowing(),4000,"prompt did not retire");
        runOnMainSync(()->require(!player.labProbeCableStarted()&&channel.traffic.get()==0,
                                 "revoked prompt initiated a cable or sent data"));
    }
    @Override public void onStart(){
        Bundle out=new Bundle();
        try{
            Intent intent=new Intent(Intent.ACTION_MAIN).setClassName(getTargetContext().getPackageName(),
                "com.gitsnup.mgbaandroid.DirectActivity").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            DirectActivity player=(DirectActivity)startActivitySync(intent);
            eventually(player::labProbeReady,12000,"synthetic cartridge did not produce a native frame");

            DeniedChannel clickNo=new DeniedChannel();
            AlertDialog denied=prompt(player,clickNo);
            runOnMainSync(()->require(denied.getButton(AlertDialog.BUTTON_NEGATIVE).performClick(),"No button click"));
            retired(player,clickNo,denied);

            DeniedChannel optout=new DeniedChannel();
            AlertDialog optoutDialog=prompt(player,optout);
            runOnMainSync(player::labProbeDisableWifi);
            retired(player,optout,optoutDialog);
            runOnMainSync(()->{
                Button stale=optoutDialog.getButton(AlertDialog.BUTTON_POSITIVE);
                require(stale!=null,"stale consent control must be exercised");
                require(stale.performClick(),"late opt-out click dispatched");
            });
            waitForIdleSync();
            retired(player,optout,optoutDialog);

            DeniedChannel background=new DeniedChannel();
            AlertDialog stale=prompt(player,background);
            require(getUiAutomation().performGlobalAction(AccessibilityService.GLOBAL_ACTION_HOME),
                    "AOSP Home did not dispatch");
            eventually(()->!player.labProbeForeground(),4000,"AOSP did not pause the Player");
            retired(player,background,stale);
            runOnMainSync(()->require(stale.getButton(AlertDialog.BUTTON_POSITIVE).performClick(),"late Home click dispatched"));
            waitForIdleSync();
            retired(player,background,stale);

            out.putString("recovery_lifecycle","RECOVERY_PLAYER_LIFECYCLE_OK");
            out.putString("stream","\nRECOVERY_PLAYER_LIFECYCLE_OK\n");
            finish(Activity.RESULT_OK,out);
        }catch(Throwable failure){
            out.putString("stream","\nRECOVERY_PLAYER_LIFECYCLE_FAILED: "+failure.getMessage()+"\n");
            finish(Activity.RESULT_CANCELED,out);
        }
    }
}
