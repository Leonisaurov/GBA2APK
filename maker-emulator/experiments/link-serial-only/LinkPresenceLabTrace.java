package com.gitsnup.mgbaandroid;

/** Test APK only; no ROM, peer details or raw packets in these fixed phase markers. */
final class LinkPresenceLabTrace {
    static void trace(String phase){
        android.util.Log.i("MakerPresenceProbe",phase+" "+android.os.SystemClock.elapsedRealtime());
    }
}
