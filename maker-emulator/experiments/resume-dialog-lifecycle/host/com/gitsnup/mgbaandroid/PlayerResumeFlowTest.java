package com.gitsnup.mgbaandroid;

import android.app.Activity;
import android.app.AlertDialog;
import java.util.ArrayDeque;

final class PlayerResumeFlowTest {
    private static final ThreadLocal<String> running=ThreadLocal.withInitial(()->"test");
    private static void check(boolean ok,String message){if(!ok)throw new AssertionError(message);}
    private static final class Lane implements PlayerResumeFlow.Dispatch {
        final String name;
        final ArrayDeque<Runnable> pending=new ArrayDeque<>();
        volatile boolean closed;
        Lane(String name){this.name=name;}
        public synchronized boolean post(Runnable r){if(closed)return false;pending.add(r);return true;}
        private synchronized Runnable next(){return pending.poll();}
        void run(){
            Runnable action;
            while((action=next())!=null){
                String before=running.get();running.set(name);
                try{action.run();}finally{running.set(before);}
            }
        }
    }
    private static final class Proof implements AutoCloseable {
        final int checkpoint;
        int closed;
        Proof(int checkpoint){this.checkpoint=checkpoint;}
        public void close(){check(++closed==1,"closed proof twice");}
    }
    private static final class Side implements PlayerResumeFlow.Endpoint<Proof> {
        int prepared,adopted,rejected,connected,cancelled,gameClosed;
        final int expected;
        final Proof proof;
        boolean approved;
        Runnable duringConnect;
        Side(int expected,int actual){this.expected=expected;this.proof=new Proof(actual);}
        public PlayerResumeFlow.Attempt<Proof> prepare(boolean yes) {
            check(running.get().equals("core"),"prepare on wrong executor");
            prepared++;approved=yes;
            return new PlayerResumeFlow.Attempt<Proof>(){
                public Proof connect() {
                    check(running.get().equals("network"),"connect on core/UI");
                    connected++;
                    if(duringConnect!=null)duringConnect.run();
                    return proof;
                }
                public void cancel(){check(++cancelled==1,"attempt cancelled twice");}
            };
        }
        public boolean adopt(PlayerResumeFlow.Attempt<Proof> a, Proof p){
            check(running.get().equals("core"),"adopt off the real owner lane");
            check(approved&&p==proof&&p.closed==0,"unexpected proof or approval");
            if(p.checkpoint!=expected){rejected++;return false;}
            adopted++;return true;
        }
        public void closeGame(){
            check(running.get().equals("core"),"close on wrong executor");
            gameClosed++;
        }
    }
    private static final class Lab {
        long now=10;
        final Lane ui=new Lane("ui"),core=new Lane("core"),net=new Lane("network");
        final Activity app=new Activity();
        final DirectBattleResumeUi dialog=new DirectBattleResumeUi(app);
        final PlayerResumeFlow<Proof> flow=new PlayerResumeFlow<>(dialog,ui,core,net,()->now);
        AlertDialog panel(String title,String positive,String negative){
            AlertDialog a=app.shown;
            check(a!=null&&a.visible&&a.title.equals(title),"expected panel "+title);
            check(java.util.Objects.equals(a.yes,positive)&&java.util.Objects.equals(a.no,negative),"wrong visible actions");
            return a;
        }
        AlertDialog offered(Side side){
            flow.offer(side,100,true);ui.run();
            return panel("¿Retomar el 2 contra 2?","Retomar","Rechazar");
        }
        AlertDialog waiting(){return panel("Esperando a tu amigo",null,"Cancelar");}
        AlertDialog paused(){return panel("La pelea sigue en pausa","Cerrar juego","Mantener pausa");}
        void complete(){net.run();core.run();ui.run();}
    }
    static void success(){
        Lab l=new Lab();Side side=new Side(11,11);
        AlertDialog initial=l.offered(side);
        check(!initial.outside&&side.connected==0,"implicit acceptance/cancel");
        initial.press(true);l.core.run();l.ui.run();
        AlertDialog waiting=l.waiting();check(!waiting.outside,"touch outside could dismiss waiting");
        initial.positive.onClick(initial,-1); // stale callback of same generation, different dialog
        check(l.waiting()==waiting&&side.prepared==1,"old dialog touched newer presentation");
        l.net.run();
        check(side.connected==1&&side.adopted==0&&l.waiting()==waiting,"worker mutated owner/UI");
        l.core.run();l.ui.run();
        check(side.adopted==1&&side.proof.closed==0&&l.app.shown==null,"failed ownership transfer");
        waiting.negative.onClick(waiting,-2);l.core.run();
        l.flow.pause();l.ui.run();
        check(side.cancelled==0&&side.adopted==1,"late cancellation altered adopted proof");
    }
    static void rejectAndClose(){
        Lab l=new Lab();Side side=new Side(21,21);
        l.offered(side).press(false);l.core.run();l.ui.run();l.paused();l.complete();
        check(!side.approved&&side.prepared==1&&side.connected==1&&side.adopted==0&&side.proof.closed==1,
            "connect returning valid proof bypassed explicit refusal");
        AlertDialog paused=l.paused();paused.press(true);paused.positive.onClick(paused,-1);
        l.core.run();
        check(side.gameClosed==1,"paused exit was not one-shot");
    }
    static void cancelValidResult(){
        Lab l=new Lab();Side side=new Side(31,31);
        l.offered(side).press(true);l.core.run();l.ui.run();
        AlertDialog waiting=l.waiting();
        l.net.run();waiting.cancelByUser();l.ui.run();l.paused();
        l.core.run();l.ui.run();
        check(side.proof.closed==1&&side.cancelled==1&&side.adopted==0,"cancel lost to queued valid proof");
    }
    static void pauseAndDifferentOwner(){
        Lab l=new Lab();Side old=new Side(41,41),fresh=new Side(42,42);
        l.offered(old).press(true);l.core.run();l.ui.run();AlertDialog oldWaiting=l.waiting();
        l.net.run();
        l.flow.pause();l.offered(fresh).press(true);l.core.run();l.ui.run();
        oldWaiting.negative.onClick(oldWaiting,-2);
        l.waiting();l.complete();
        check(old.proof.closed==1&&old.cancelled==1&&old.adopted==0,"old owner accepted late proof");
        check(fresh.adopted==1&&fresh.proof.closed==0&&l.app.shown==null,"old callback touched new owner");
    }
    static void lifecycleDuringConnect(){
        Lab l=new Lab();Side s=new Side(51,51);
        l.offered(s).press(true);l.core.run();l.ui.run();
        s.duringConnect=()->{l.flow.destroy();l.app.markDestroyed();};
        l.complete();
        check(s.proof.closed==1&&s.cancelled==1&&s.adopted==0&&l.app.shown==null,
            "destroyed Player received live connection");
        Side ignored=new Side(52,52);
        l.flow.offer(ignored,200,true);l.ui.run();
        check(l.app.shown==null&&ignored.prepared==0,"destroyed view reopened");
    }
    static void expiredOrMismatched(){
        Lab l=new Lab();Side expired=new Side(61,61);
        l.offered(expired).press(true);l.core.run();l.ui.run();l.net.run();l.now=101;
        l.core.run();l.ui.run();l.paused();
        check(expired.adopted==0&&expired.proof.closed==1,"late proof adopted past deadline");
        l.now=10;Side wrong=new Side(62,63);
        l.offered(wrong).press(true);l.core.run();l.ui.run();l.complete();l.paused();
        check(wrong.proof.closed==1&&wrong.adopted==0&&wrong.rejected==1,"mismatch changed paused state");
    }
    static void inFlightTimeout() throws Exception {
        Lab l=new Lab();Side constrained=new Side(65,65);
        l.offered(constrained).press(true);l.core.run();l.ui.run();l.waiting();
        java.util.concurrent.CountDownLatch entered=new java.util.concurrent.CountDownLatch(1);
        java.util.concurrent.CountDownLatch complete=new java.util.concurrent.CountDownLatch(1);
        java.util.concurrent.atomic.AtomicReference<Throwable> failure=new java.util.concurrent.atomic.AtomicReference<>();
        constrained.duringConnect=()->{
            entered.countDown();
            try{check(complete.await(5,java.util.concurrent.TimeUnit.SECONDS),"synthetic peer did not return");}
            catch(InterruptedException interrupted){Thread.currentThread().interrupt();throw new AssertionError(interrupted);}
        };
        Thread transport=new Thread(()->{try{l.net.run();}catch(Throwable e){failure.set(e);}},"host-network-worker");
        transport.setDaemon(true);transport.start();
        try{
            check(entered.await(5,java.util.concurrent.TimeUnit.SECONDS),"missing actual worker");
            l.now=101;l.flow.expire();l.ui.run();l.paused();
            check(constrained.cancelled==1&&constrained.adopted==0,"owner deadline depended on worker returning");
        }finally{complete.countDown();transport.join(6000);}
        check(!transport.isAlive()&&failure.get()==null,"synthetic network thread failed: "+failure.get());
        l.core.run();l.ui.run();l.paused();
        check(constrained.cancelled==1&&constrained.proof.closed==1&&constrained.adopted==0,
            "late proof escaped after timer cancellation");
    }
    static void droppedCallbacks(){
        Lab l=new Lab();Side dropNetwork=new Side(71,71);
        l.offered(dropNetwork).press(true);l.net.closed=true;l.core.run();l.ui.run();l.paused();
        check(dropNetwork.cancelled==1&&dropNetwork.connected==0,"queue rejection leaked a pending attempt");
        l.net.closed=false;Side dropCore=new Side(72,72);
        l.offered(dropCore).press(true);l.core.run();l.ui.run();l.core.closed=true;
        l.net.run();l.ui.run();l.paused();
        check(dropCore.proof.closed==1&&dropCore.cancelled==1&&dropCore.adopted==0,"stopped core leaked proof");
    }
    static void noTransportAndUnavailable(){
        Lab l=new Lab();Side s=new Side(81,81);
        l.flow.offer(s,100,false);l.ui.run();l.paused();l.complete();
        check(s.prepared==0&&s.connected==0,"ineligible endpoint initiated traffic");
        l.flow.pause();l.app.markFinished();l.flow.offer(s,100,true);l.ui.run();
        check(l.app.shown==null,"finishing activity displayed offer");
        Activity app=new Activity();DirectBattleResumeUi modal=new DirectBattleResumeUi(app);int[] exits={0};
        modal.noReserve(1,()->exits[0]++);AlertDialog reserve=app.shown;
        check(reserve.title.equals("No hay sustituto disponible"),"reserve hold copy");
        reserve.cancelByUser();check(app.shown==reserve&&exits[0]==0,"no-reserve hold silently dismissed");
        reserve.press(true);reserve.positive.onClick(reserve,-1);
        check(exits[0]==1,"stale reserve button called exit twice");
    }
    public static void main(String[] args)throws Exception{
        success();rejectAndClose();cancelValidResult();pauseAndDifferentOwner();lifecycleDuringConnect();
        expiredOrMismatched();inFlightTimeout();droppedCallbacks();noTransportAndUnavailable();
        System.out.println("PASS 9 synthetic Maker lifecycle/dialog scenarios (no device, ROM, signing or transport)");
    }
}
