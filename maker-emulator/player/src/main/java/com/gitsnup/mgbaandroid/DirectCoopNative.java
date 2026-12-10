package com.gitsnup.mgbaandroid;

/** A verified local profile is required; there is no address-bearing JNI API. */
final class DirectCoopNative {
    private DirectCoopNative(){}
    private static native boolean enabled();
    static boolean built(){
        try{return enabled();}catch(UnsatisfiedLinkError off){return false;}
    }
    static native boolean arm(long core,byte[] expectedRomSha,int expectedSize);
    static native boolean armChat(long core,byte[] expectedRomSha,int expectedSize);
    static native long[] chatContact(long core);
    static native byte[] confirmedText(long core);
    static native boolean ackText(long core,long epoch,long ticket);
    static native long[] menuPoll(long core);
    static native int nextTicket(long core);
    static native boolean menuWrite(long core,int kind,int ticket,int frames);
    static native byte[] localName(long core,int ticket,int choice);
    static native boolean profile(long core,int ticket,int choice,byte[] chosenName,int look);
    static native long[] sample(long core);
    static native boolean publish(long core,long epoch,long sender,int commit,int seq,int map,int x,int y,int flags);
    static native void disarm(long core,boolean clear);
}
