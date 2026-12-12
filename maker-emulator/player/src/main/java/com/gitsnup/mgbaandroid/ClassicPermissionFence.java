package com.gitsnup.mgbaandroid;

/** Host-testable decision shared by the Android Bluetooth admission boundaries. */
final class ClassicPermissionFence {
    static boolean canApprove(boolean foreground, boolean granted, boolean current, boolean closed) {
        return foreground && granted && current && !closed;
    }
    static void handoff(boolean foreground, boolean granted, boolean current, boolean attemptClosed,
                        java.util.function.BooleanSupplier channelClosed,Runnable admitBluetooth,Runnable closeBluetooth) {
        if(canApprove(foreground,granted,current,attemptClosed)&&!channelClosed.getAsBoolean())admitBluetooth.run();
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
    private ClassicPermissionFence(){}
}
