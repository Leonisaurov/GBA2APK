package com.gitsnup.mgbaandroid;

/** A one-use Wi-Fi invitation's callbacks belong to its original UI and attempt. */
final class DirectLanInvitationActions {
    private DirectLanInvitationActions() {}

    static void run(boolean sameDialog, boolean currentAttempt, Runnable action) {
        if(sameDialog && currentAttempt)action.run();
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
