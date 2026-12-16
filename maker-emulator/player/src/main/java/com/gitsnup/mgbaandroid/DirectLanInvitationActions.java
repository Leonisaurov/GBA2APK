package com.gitsnup.mgbaandroid;

import java.util.function.BooleanSupplier;
import java.util.function.LongSupplier;

/** A one-use Wi-Fi invitation's callbacks belong to its original UI and attempt. */
final class DirectLanInvitationActions {
    private DirectLanInvitationActions() {}

    static void run(boolean sameDialog, boolean currentAttempt, Runnable action) {
        if(sameDialog && currentAttempt)action.run();
    }
    /** Check the owning token before any policy or effect, including a network lookup. */
    static void runCurrentDialog(Object owned,Object clicked,BooleanSupplier usable,Runnable action) {
        if(owned!=null && owned==clicked && usable.getAsBoolean())action.run();
    }
    static void finishCurrentDialog(Object owned,Object clicked,BooleanSupplier usable,Runnable retire,
                                    BooleanSupplier stillUsable,Runnable action) {
        runCurrentDialog(owned,clicked,usable,()->{
            retire.run();
            if(stillUsable.getAsBoolean())action.run();
        });
    }
    static String failureMessage(Exception failure,boolean hosting){
        if(failure instanceof DirectLanTls.NotApproved)
            return hosting?"La invitación de Link no se aprobó.":
                    "El anfitrión no aprobó la invitación de Link.";
        return "No se pudo enlazar. Confirma la misma red e intenta otra vez.";
    }
    static void leaveCable(DirectLanWire wire,BooleanSupplier leftByUser){
        // Receive-side loss may be visible before the queued button
        // callback. Do not revoke the owner's still-pending loss notice.
        if(!wire.isClosed()&&!leftByUser.getAsBoolean())wire.close();
    }
    /** UI-owned handle; removes the queued task without disturbing active I/O. */
    static final class WorkSlot {
        private final java.util.concurrent.ThreadPoolExecutor executor;
        private Runnable queued;
        WorkSlot(java.util.concurrent.ThreadPoolExecutor executor){this.executor=executor;}
        void submit(Runnable task){
            queued=task;
            executor.execute(task);
        }
        void cancel(){
            Runnable task=queued;queued=null;
            if(task!=null)executor.remove(task);
        }
    }
    static final class Approval {
        private final java.util.concurrent.CountDownLatch done=new java.util.concurrent.CountDownLatch(1);
        private final LongSupplier nanoTime;
        private boolean accepted,armed;
        private long deadline;
        Approval(){this(System::nanoTime);}
        Approval(LongSupplier nanoTime){this.nanoTime=nanoTime;}
        synchronized boolean beginWindow(long timeout,java.util.concurrent.TimeUnit unit){
            if(armed||done.getCount()==0)return false;
            deadline=nanoTime.getAsLong()+unit.toNanos(timeout);
            armed=true;
            return true;
        }
        synchronized boolean pending(){
            return done.getCount()!=0&&(!armed||deadline-nanoTime.getAsLong()>0);
        }
        void respond(boolean currentDialog,boolean currentAttempt,boolean allow){
            if(currentDialog&&currentAttempt)decide(allow);
        }
        private synchronized void decide(boolean allow){
            if(done.getCount()==0)return;
            accepted=allow&&(!armed||deadline-nanoTime.getAsLong()>0);
            done.countDown();
        }
        void cancel(){decide(false);}
        boolean await(long timeout,java.util.concurrent.TimeUnit unit)throws InterruptedException{
            try{return done.await(timeout,unit)&&accepted;}
            finally{cancel();}
        }
        boolean awaitWhileConnected(long timeout,java.util.concurrent.TimeUnit unit,
                                    DirectLanTls.PendingPeer peer)throws InterruptedException,java.io.IOException {
            final long cutoff;
            synchronized(this){cutoff=armed?deadline:nanoTime.getAsLong()+unit.toNanos(timeout);}
            try{
                while(done.getCount()!=0){
                    if(cutoff-nanoTime.getAsLong()<=0)return false;
                    peer.check();
                    long left=cutoff-nanoTime.getAsLong();
                    if(left<=0)return false;
                    done.await(Math.min(left,java.util.concurrent.TimeUnit.MILLISECONDS.toNanos(100)),
                               java.util.concurrent.TimeUnit.NANOSECONDS);
                }
                return cutoff-nanoTime.getAsLong()>0&&accepted;
            }finally{cancel();}
        }
    }
}
