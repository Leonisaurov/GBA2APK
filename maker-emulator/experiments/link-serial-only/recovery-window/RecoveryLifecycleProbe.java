package com.gitsnup.mgbaandroid;

import android.accessibilityservice.AccessibilityService;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.Instrumentation;
import android.content.Intent;
import android.os.Bundle;
import android.os.SystemClock;
import android.widget.Button;
import android.util.Log;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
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
    private static final class ReplacementChannel implements DirectLinkOwner.Channel {
        final AtomicBoolean peerEof=new AtomicBoolean();
        final AtomicReference<DirectLinkOwner.Packet> inbox=new AtomicReference<>();
        final AtomicInteger livenessChecks=new AtomicInteger();
        final AtomicInteger closed=new AtomicInteger(), modes=new AtomicInteger(), other=new AtomicInteger(), polls=new AtomicInteger();
        public boolean send(DirectLinkOwner.Packet p){
            if(p.kind==DirectLinkOwner.MODE)modes.incrementAndGet();else other.incrementAndGet();
            return !isClosed();
        }
        public DirectLinkOwner.Packet poll(){polls.incrementAndGet();return inbox.getAndSet(null);}
        public boolean isClosed(){livenessChecks.incrementAndGet();return closed.get()!=0||peerEof.get();}
        public void close(){closed.incrementAndGet();}
    }
    @Override public void onCreate(Bundle args){super.onCreate(args);start();}
    private static void require(boolean good,String why){if(!good)throw new AssertionError(why);}
    private static final String TAG="MakerRecoveryLifecycle";
    private void checkedMain(Runnable task){
        // An exception on Android's main thread otherwise kills the test process
        // instead of reaching the catch around Instrumentation.onStart.
        AtomicReference<Throwable> error=new AtomicReference<>();
        runOnMainSync(()->{
            try{task.run();}catch(Throwable failure){error.set(failure);}
        });
        if(error.get()!=null)throw new AssertionError("Main-thread probe failed",error.get());
    }
    private void eventually(BooleanSupplier test,long ms,String reason){
        long until=SystemClock.uptimeMillis()+ms;
        while(SystemClock.uptimeMillis()<until){
            AtomicBoolean ok=new AtomicBoolean();
            checkedMain(()->ok.set(test.getAsBoolean()));
            if(ok.get())return;
            SystemClock.sleep(30);
        }
        throw new AssertionError(reason);
    }
    private AlertDialog prompt(DirectActivity player,DeniedChannel c){
        checkedMain(()->player.labProbeStage(c));
        eventually(()->player.labProbeDialog()!=null&&player.labProbeDialog().isShowing()&&player.labProbeHeld(),
                   4000,"expected recovered-cable confirmation");
        AlertDialog[] dialog=new AlertDialog[1];
        checkedMain(()->{
            require(!c.closed.get()&&!player.labProbeCableStarted()&&c.traffic.get()==0,
                    "a prompt by itself must not start the cable");
            dialog[0]=player.labProbeDialog();
        });
        return dialog[0];
    }
    private void retired(DirectActivity player,DeniedChannel channel,AlertDialog stale){
        eventually(()->channel.closed.get()&&!player.labProbeHeld()&&!stale.isShowing(),4000,"prompt did not retire");
        checkedMain(()->require(!player.labProbeCableStarted()&&channel.traffic.get()==0,
                                 "revoked prompt initiated a cable or sent data"));
    }
    private void replacement(DirectActivity player) throws InterruptedException {
        CountDownLatch entered=new CountDownLatch(1), release=new CountDownLatch(1), drained=new CountDownLatch(1);
        AtomicBoolean timedOut=new AtomicBoolean();
        DeniedChannel old=new DeniedChannel();
        ReplacementChannel next=new ReplacementChannel();
        try{
            checkedMain(()->require(player.labProbePostToOwner(()->{
                entered.countDown();
                try{if(!release.await(5,TimeUnit.SECONDS))timedOut.set(true);}
                catch(InterruptedException interrupted){Thread.currentThread().interrupt();timedOut.set(true);}
            }),"could not queue owner barrier"));
            Log.i(TAG,"replacement_barrier_queued");
            require(entered.await(3,TimeUnit.SECONDS),"owner barrier never entered");
            checkedMain(()->{
                require(player.labProbeReserveReplacement(old,next),"could not queue replacement in actual Activity");
                require(!old.closed.get()&&!next.isClosed()&&!player.labProbeOwnsCable(),
                        "owner callbacks crossed the barrier");
                require(player.labProbePostToOwner(drained::countDown),"could not queue replacement receipt");
            });
        }finally{release.countDown();}
        Log.i(TAG,"replacement_barrier_released");
        require(drained.await(4,TimeUnit.SECONDS)&&!timedOut.get(),"owner did not drain replacement callbacks");
        Log.i(TAG,"replacement_owner_drained");
        eventually(()->player.labProbeOwnsCable()&&next.modes.get()>0,4000,"replacement did not announce native mode");
        requiredReplacementState(old,next);
        CountDownLatch staleStopDrained=new CountDownLatch(1);
        checkedMain(()->{
            player.labProbeRetireActiveWifi();
            require(player.labProbePostToOwner(staleStopDrained::countDown),"could not queue active scoped-stop receipt");
        });
        require(staleStopDrained.await(4,TimeUnit.SECONDS),"owner did not drain retired transport stop");
        int previousPolls=next.polls.get();
        eventually(()->player.labProbeOwnsCable()&&next.polls.get()>previousPolls,4000,
                "stale Wi-Fi stop interrupted the active Bluetooth-owned cable");
        requiredReplacementState(old,next);
        checkedMain(player::labProbeRetireActiveBluetooth);
        eventually(()->!player.labProbeCableStarted()&&next.closed.get()==1,4000,"replacement did not retire normally");
        require(next.closed.get()==1&&old.traffic.get()==0,"retirement acted on the wrong channel");
    }
    private static void requiredReplacementState(DeniedChannel old,ReplacementChannel next){
        require(old.closed.get()&&old.traffic.get()==0&&!next.isClosed()&&next.other.get()==0,
                "obsolete Wi-Fi callback affected the replacement, or unexpected data was sent");
    }
    private void activePeerEof(DirectActivity player){
        ReplacementChannel lost=new ReplacementChannel();
        checkedMain(()->player.labProbeOpenWifi(lost));
        eventually(()->player.labProbeOwnsCable()&&lost.modes.get()>0&&lost.polls.get()>0,4000,
                "EOF fixture did not establish its cable owner");
        long before=player.labProbeSoloFrames();
        lost.peerEof.set(true); // Transport-side loss, not a dispatch of either UI stop.
        eventually(()->lost.closed.get()==1&&!player.labProbeCableStarted()&&player.labProbeSoloFrames()>before+1,
                4000,"transport EOF did not release the owner and resume native solo frames");
        ReplacementChannel fresh=new ReplacementChannel();
        checkedMain(()->player.labProbeOpenWifi(fresh));
        eventually(()->player.labProbeOwnsCable()&&fresh.modes.get()>0&&fresh.polls.get()>0,4000,
                "fresh admission after EOF was blocked");
        require(lost.closed.get()==1&&lost.other.get()==0&&fresh.other.get()==0,
                "link error retried a retired endpoint or generated data without a peer");
        // A reader already returning from transport IO can publish late into its
        // own retired inbox. Wire epoch 1 is also valid on the fresh channel.
        // Keep the stale packet observable instead of filtering on the fixture.
        int oldPolls=lost.polls.get(), oldChecks=lost.livenessChecks.get(),oldModes=lost.modes.get();
        int freshPolls=fresh.polls.get();
        long nativeFrames=player.labProbeCableFrames();
        DirectLinkOwner.Packet late=new DirectLinkOwner.Packet(DirectLinkOwner.MODE,1,0,1,0);
        require(late.valid()&&lost.inbox.compareAndSet(null,late),"late packet was not staged");
        eventually(()->player.labProbeOwnsCable()&&fresh.polls.get()>freshPolls+2&&
                 player.labProbeCableFrames()>nativeFrames+2,4000,"new cable did not advance after old inbox published");
        require(lost.inbox.get()==late&&lost.polls.get()==oldPolls&&lost.livenessChecks.get()==oldChecks&&
                lost.modes.get()==oldModes&&lost.other.get()==0&&lost.closed.get()==1&&
                fresh.closed.get()==0&&fresh.other.get()==0,
                "owner consulted or replayed retired endpoint into the fresh cable");
        checkedMain(player::stopLink);
        eventually(()->fresh.closed.get()==1&&!player.labProbeCableStarted(),4000,"fresh cable did not retire cleanly");
    }
    private void pausedFreshAdmission(DirectActivity player,Intent original) throws InterruptedException {
        CountDownLatch entered=new CountDownLatch(1), release=new CountDownLatch(1), drained=new CountDownLatch(1);
        AtomicBoolean expired=new AtomicBoolean();
        ReplacementChannel stale=new ReplacementChannel(), fresh=new ReplacementChannel();
        long successfulStarts=player.labProbeCableStarts();
        try{
            checkedMain(()->require(player.labProbePostToOwner(()->{
                entered.countDown();
                try{if(!release.await(15,TimeUnit.SECONDS))expired.set(true);}
                catch(InterruptedException interrupted){Thread.currentThread().interrupt();expired.set(true);}
            }),"owner barrier did not queue"));
            require(entered.await(3,TimeUnit.SECONDS),"owner barrier did not enter");
            checkedMain(()->{
                player.labProbeOpenWifi(stale);
                require(player.labProbeCableStarted()&&!player.labProbeOwnsCable()&&stale.closed.get()==0,
                        "old reservation was not queued before Home");
            });
            Log.i(TAG,"fresh_admission_reserved_before_home");
            require(getUiAutomation().performGlobalAction(AccessibilityService.GLOBAL_ACTION_HOME),
                    "Home did not dispatch with a pending new cable");
            eventually(()->!player.labProbeForeground()&&!player.labProbeCableStarted(),4000,
                    "pause did not synchronously revoke the queued admission");
            require(stale.closed.get()==0&&stale.livenessChecks.get()==0,
                    "the blocked owner unexpectedly consulted the old endpoint");
            Intent front=new Intent(original).addFlags(Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
            checkedMain(()->getTargetContext().startActivity(front));
            eventually(player::labProbeForeground,4000,"same Player Activity did not resume");
            require(!expired.get(),"owner barrier expired before foreground resumed");
            checkedMain(()->{
                player.labProbeOpenWifi(fresh);
                require(player.labProbeCableStarted()&&!player.labProbeOwnsCable()&&fresh.closed.get()==0,
                        "fresh approval failed to reserve while old callback was still queued");
                require(player.labProbePostToOwner(drained::countDown),"owner receipt did not queue");
            });
        }finally{release.countDown();}
        require(drained.await(5,TimeUnit.SECONDS)&&!expired.get(),"owner did not drain the lifecycle callbacks");
        eventually(()->player.labProbeOwnsCable()&&fresh.modes.get()>0&&fresh.polls.get()>0,4000,
                "new admission did not survive lifecycle drain");
        long frames=player.labProbeCableFrames();
        eventually(()->player.labProbeOwnsCable()&&player.labProbeCableFrames()>frames+2,4000,
                "fresh cable stopped producing native frames");
        require(player.labProbeCableStarts()==successfulStarts+1&&stale.closed.get()==1&&
                stale.livenessChecks.get()==0&&stale.polls.get()==0&&stale.modes.get()==0&&stale.other.get()==0&&
                fresh.closed.get()==0&&fresh.other.get()==0,
                "stale admission consulted transport or started a native owner after Home/return");
        checkedMain(player::stopLink);
        eventually(()->fresh.closed.get()==1&&!player.labProbeCableStarted(),4000,
                "fresh cable did not retire once");
    }
    private void staleLanDialog(DirectActivity player){
        DirectLanPanel[] panel=new DirectLanPanel[1];
        checkedMain(()->{
            panel[0]=player.labProbeRealLanPanel();
            require(panel[0]!=null,"actual LAN panel unavailable");
        });
        for(boolean guarded:new boolean[]{false,true}){
            AlertDialog[] pair=new AlertDialog[2];
            checkedMain(()->{
                pair[0]=panel[0].labStagePending(guarded);
                Button oldButton=pair[0].getButton(AlertDialog.BUTTON_NEGATIVE);
                require(oldButton!=null&&panel[0].labPending(pair[0]),"old pending dialog was not interactive");
                panel[0].stop();
                pair[1]=panel[0].labStagePending(true);
                require(panel[0].labPending(pair[1])&&!pair[0].isShowing(),"new dialog did not replace retired dialog");
                require(oldButton.performClick(),"old negative callback was not dispatched");
            });
            waitForIdleSync();
            checkedMain(()->{
                require(panel[0].labPending(pair[1])==guarded,
                        guarded?"retired Cancel closed the fresh attempt":"baseline did not reproduce unscoped cancellation");
                if(guarded)require(pair[1].getButton(AlertDialog.BUTTON_NEGATIVE).performClick(),
                        "live negative callback was not dispatched");
            });
            waitForIdleSync();
            checkedMain(()->require(!panel[0].labPending(pair[1])&&!pair[1].isShowing()&&!player.labProbeCableStarted(),
                    "legitimate cancellation did not retire the pending attempt"));
        }
    }
    @Override public void onStart(){
        Bundle out=new Bundle();
        try{
            Intent intent=new Intent(Intent.ACTION_MAIN).setClassName(getTargetContext().getPackageName(),
                "com.gitsnup.mgbaandroid.DirectActivity").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            DirectActivity player=(DirectActivity)startActivitySync(intent);
            Log.i(TAG,"activity_started");
            eventually(player::labProbeReady,12000,"synthetic cartridge did not produce a native frame");

            Log.i(TAG,"native_frame_ready");
            DeniedChannel clickNo=new DeniedChannel();
            AlertDialog denied=prompt(player,clickNo);
            checkedMain(()->require(denied.getButton(AlertDialog.BUTTON_NEGATIVE).performClick(),"No button click"));
            retired(player,clickNo,denied);

            Log.i(TAG,"local_decline_verified");
            DeniedChannel optout=new DeniedChannel();
            AlertDialog optoutDialog=prompt(player,optout);
            checkedMain(player::labProbeDisableWifi);
            retired(player,optout,optoutDialog);
            checkedMain(()->{
                Button stale=optoutDialog.getButton(AlertDialog.BUTTON_POSITIVE);
                require(stale!=null,"stale consent control must be exercised");
                require(stale.performClick(),"late opt-out click dispatched");
            });
            waitForIdleSync();
            retired(player,optout,optoutDialog);

            Log.i(TAG,"optout_verified_start_replacement");
            replacement(player);
            Log.i(TAG,"replacement_verified_start_transport_eof");
            activePeerEof(player);
            Log.i(TAG,"transport_eof_verified");
            pausedFreshAdmission(player,intent);
            Log.i(TAG,"pending_admission_home_return_verified");
            staleLanDialog(player);
            Log.i(TAG,"stale_lan_cancel_verified");

            DeniedChannel background=new DeniedChannel();
            AlertDialog stale=prompt(player,background);
            require(getUiAutomation().performGlobalAction(AccessibilityService.GLOBAL_ACTION_HOME),
                    "AOSP Home did not dispatch");
            eventually(()->!player.labProbeForeground(),4000,"AOSP did not pause the Player");
            retired(player,background,stale);
            checkedMain(()->require(stale.getButton(AlertDialog.BUTTON_POSITIVE).performClick(),"late Home click dispatched"));
            waitForIdleSync();
            retired(player,background,stale);

            out.putString("recovery_lifecycle","RECOVERY_PLAYER_LIFECYCLE_OK");
            out.putString("link_active_eof","LINK_ACTIVITY_ACTIVE_EOF_SOLO_OK");
            out.putString("link_eof_late_inbox","LINK_ACTIVITY_EOF_LATE_INBOX_OK");
            out.putString("link_home_fresh_admission","LINK_ACTIVITY_HOME_FRESH_ADMISSION_OK");
            out.putString("link_stale_lan_cancel","LINK_ACTIVITY_STALE_LAN_CANCEL_OK");
            out.putString("link_scoped_stop","LINK_ACTIVITY_ACTIVE_SCOPED_STOP_OK");
            out.putString("link_replacement","LINK_ACTIVITY_REPLACEMENT_FIFO_OK");
            out.putString("stream","\nLINK_ACTIVITY_REPLACEMENT_FIFO_OK\nRECOVERY_PLAYER_LIFECYCLE_OK\n");
            finish(Activity.RESULT_OK,out);
        }catch(Throwable failure){
            Log.e(TAG,"Probe failed",failure);
            Throwable detail=failure.getCause()==null?failure:failure.getCause();
            out.putString("stream","\nRECOVERY_PLAYER_LIFECYCLE_FAILED: "+detail+"\n");
            finish(Activity.RESULT_CANCELED,out);
        }
    }
}
