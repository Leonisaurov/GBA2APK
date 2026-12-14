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
