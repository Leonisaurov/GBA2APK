package com.gitsnup.mgbaandroid;

/** Confines a passive pairing invitation's Cancel to the current prompt and attempt. */
final class DirectCoopInvitationCancel {
    static void run(boolean currentPrompt,boolean currentAttempt,Runnable stop){
        if(currentPrompt&&currentAttempt)stop.run();
    }
    private DirectCoopInvitationCancel(){}
}
