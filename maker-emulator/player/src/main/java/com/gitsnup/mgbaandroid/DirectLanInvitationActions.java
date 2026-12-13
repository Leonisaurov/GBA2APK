package com.gitsnup.mgbaandroid;

/** A one-use Wi-Fi invitation's callbacks belong to its original UI and attempt. */
final class DirectLanInvitationActions {
    private DirectLanInvitationActions() {}

    static void run(boolean sameDialog, boolean currentAttempt, Runnable action) {
        if(sameDialog && currentAttempt)action.run();
    }
}
