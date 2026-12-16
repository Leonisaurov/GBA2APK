package com.gitsnup.mgbaandroid;

/** Host-testable decision shared by the Android Bluetooth admission boundaries. */
final class ClassicPermissionFence {
    static boolean canApprove(boolean foreground, boolean granted, boolean current, boolean closed,
                              java.util.function.BooleanSupplier bonded) {
        return foreground && granted && current && !closed && stillBonded(bonded);
    }
    static boolean stillBonded(java.util.function.BooleanSupplier bonded) {
        try { return bonded.getAsBoolean(); }
        catch(SecurityException permissionChanged) { return false; }
    }
    static void handoff(boolean foreground, boolean granted, boolean current, boolean attemptClosed,
                        java.util.function.BooleanSupplier bonded,java.util.function.BooleanSupplier channelClosed,Runnable admitBluetooth,Runnable closeBluetooth) {
        if(canApprove(foreground,granted,current,attemptClosed,bonded)&&!channelClosed.getAsBoolean())admitBluetooth.run();
        else closeBluetooth.run();
    }
    static boolean invitationClipboard(boolean currentPrompt,boolean focused,boolean foreground,boolean granted){
        return currentPrompt&&focused&&foreground&&granted;
    }
    static boolean currentPromptAction(boolean currentPrompt,boolean foreground,boolean granted){
        return currentPrompt&&foreground&&granted;
    }
    static boolean invitationCancel(boolean currentPrompt, boolean currentAttempt, boolean foreground) {
        return currentPrompt && currentAttempt && foreground;
    }
    static boolean voluntaryDeparture(boolean currentDialog,boolean currentCable,boolean foreground,
                                          java.util.function.BooleanSupplier cableClosed){
        return currentDialog&&currentCable&&foreground&&!cableClosed.getAsBoolean();
    }
    static boolean mustCancelOnResume(boolean hasBluetoothLease,boolean granted) {
        return hasBluetoothLease && !granted;
    }
    enum CableLoss { DISCONNECTED, BOND_UNAVAILABLE }
    /** The selected Android device belongs to this channel, never to a later channel. */
    static final class BondLease<T> {
        final T channel;
        final Admission admission;
        final java.util.function.BooleanSupplier bonded;
        private final java.util.function.BooleanSupplier closed;
        BondLease(T channel,java.util.function.BooleanSupplier closed,java.util.function.BooleanSupplier bonded){
            this.channel=channel;this.closed=closed;this.admission=new Admission(closed);this.bonded=bonded;
        }
        void revalidate(java.util.function.Supplier<BondLease<T>> current,boolean foreground,
                        java.util.function.BooleanSupplier granted,java.util.function.BiConsumer<BondLease<T>,CableLoss> retire){
            if(!foreground||current.get()!=this)return;
            boolean disconnected=closed.getAsBoolean();
            boolean valid=!disconnected&&stillBonded(()->granted.getAsBoolean()&&bonded.getAsBoolean());
            if(current.get()!=this)return;
            // Permission and bond queries may have taken Android IPC; an
            // inbound close during that query must not leave the old cable UI.
            if(disconnected||closed.getAsBoolean())retire.accept(this,CableLoss.DISCONNECTED);
            else if(!valid)retire.accept(this,CableLoss.BOND_UNAVAILABLE);
        }
    }
    /** Exactly one explicit decision for the consent prompt owned by a TLS attempt. */
    static final class HostApproval {
        private final java.util.concurrent.atomic.AtomicReference<Boolean> decision=
            new java.util.concurrent.atomic.AtomicReference<>();
        private final java.util.concurrent.CountDownLatch completed=new java.util.concurrent.CountDownLatch(1);
        private final java.util.function.LongSupplier monotonic;
        private final long deadline;

        HostApproval(){this(System::nanoTime,20,java.util.concurrent.TimeUnit.SECONDS);}
        HostApproval(java.util.function.LongSupplier monotonic,long window,java.util.concurrent.TimeUnit unit){
            this.monotonic=monotonic;
            deadline=monotonic.getAsLong()+unit.toNanos(window);
        }
        private long remaining(){return deadline-monotonic.getAsLong();}
        void answer(boolean currentPrompt,boolean approved) {
            if(currentPrompt&&decision.compareAndSet(null,approved&&remaining()>0))completed.countDown();
        }
        void dismiss(){answer(true,false);}
        boolean await(long timeout,java.util.concurrent.TimeUnit unit) throws InterruptedException {
            // The consent window begins before Android queues the prompt.
            // A stalled worker must not start a new full wait or release a
            // decision after the original cutoff.
            long left=remaining();
            try{
                return left>0&&completed.await(Math.min(left,unit.toNanos(timeout)),
                        java.util.concurrent.TimeUnit.NANOSECONDS)
                        &&remaining()>0&&Boolean.TRUE.equals(decision.get());
            }finally{dismiss();}
        }
    }
    /** The attempt owns the waiting worker even before Android presents its dialog. */
    static final class HostConsent {
        private HostApproval current;
        private boolean retired;
        synchronized boolean begin(HostApproval approval){
            if(retired||current!=null)return false;
            current=approval;
            return true;
        }
        synchronized void end(HostApproval approval){
            if(current==approval)current=null;
        }
        void cancel(){
            HostApproval approval;
            synchronized(this){
                retired=true;
                approval=current;
                current=null;
            }
            if(approval!=null)approval.dismiss();
        }
    }
    /** UI-thread receipt for one authenticated Bluetooth wire, not just its TLS handshake. */
    static final class Admission {
        private final java.util.function.BooleanSupplier closed;
        private boolean answered,admitted;
        Admission(java.util.function.BooleanSupplier closed){this.closed=closed;}
        boolean complete(boolean current,boolean usable,boolean accepted){
            if(!current||answered)return false;
            answered=true;
            admitted=usable&&accepted&&!closed.getAsBoolean();
            return true;
        }
        boolean ready(){return admitted&&!closed.getAsBoolean();}
    }
    private ClassicPermissionFence(){}
}
