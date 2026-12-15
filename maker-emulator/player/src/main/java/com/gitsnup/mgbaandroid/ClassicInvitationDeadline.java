package com.gitsnup.mgbaandroid;

import java.io.Closeable;
import java.io.IOException;
import java.util.function.BooleanSupplier;
import java.util.function.LongSupplier;
import java.util.function.Predicate;

/** Local invitation deadline, measured by Android elapsed realtime (including sleep). */
final class ClassicInvitationDeadline {
    static final int TTL_MS=90_000;
    private final long started;
    ClassicInvitationDeadline(long started){this.started=started;}
    boolean fresh(long now){
        return remaining(now)>0;
    }
    boolean mayPresent(LongSupplier clock,BooleanSupplier canceled,
            BooleanSupplier permitted,BooleanSupplier bonded){
        if(canceled.getAsBoolean()||!fresh(clock.getAsLong()))return false;
        boolean eligible=ClassicPermissionFence.stillBonded(
            ()->permitted.getAsBoolean()&&bonded.getAsBoolean());
        // Permission and bond lookup can outlast the same local deadline.
        return eligible&&!canceled.getAsBoolean()&&fresh(clock.getAsLong());
    }
    private int remaining(long now){
        if(started<0||now<started||now-started>=TTL_MS)return 0;
        return TTL_MS-(int)(now-started);
    }
    interface Accept<T extends Closeable>{T waitFor(int timeoutMillis)throws IOException;}

    /** Only the selected transport is returned to the TLS/admission path. */
    <T extends Closeable> T acceptSelected(LongSupplier clock,BooleanSupplier canContinue,
            Accept<T> listener,Predicate<T> selected)throws IOException{
        while(canContinue.getAsBoolean()){
            int timeout=remaining(clock.getAsLong());
            if(timeout==0)break;
            T transport=listener.waitFor(timeout);
            boolean keep=false;
            try{
                if(!canContinue.getAsBoolean()||!fresh(clock.getAsLong()))break;
                // Matching the Android device may cross an IPC boundary.
                // A match never transfers a socket after the same invitation
                // has been revoked or reached its original deadline.
                keep=selected.test(transport)&&canContinue.getAsBoolean()&&fresh(clock.getAsLong());
                if(keep)return transport;
            }finally{
                if(!keep)transport.close();
            }
        }
        throw new IOException("Bluetooth invitation unavailable");
    }
}
