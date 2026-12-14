package com.gitsnup.mgbaandroid;

import java.util.function.BooleanSupplier;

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
        private boolean accepted;
        void respond(boolean currentDialog,boolean currentAttempt,boolean allow){
            if(currentDialog&&currentAttempt)decide(allow);
        }
        private synchronized void decide(boolean allow){
            if(done.getCount()==0)return;
            accepted=allow;
            done.countDown();
        }
        void cancel(){decide(false);}
        boolean await(long timeout,java.util.concurrent.TimeUnit unit)throws InterruptedException{
            try{return done.await(timeout,unit)&&accepted;}
            finally{cancel();}
        }
    }
}
