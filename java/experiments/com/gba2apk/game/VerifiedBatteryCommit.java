package com.gba2apk.game;

import java.io.IOException;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.Objects;

/** Host-only proposal for the dirty marker, called from a serialized save lane. */
final class VerifiedBatteryCommit {
    private final Path path;
    private final BatterySaveOrder.Store store;
    private byte[] durable;
    private boolean verified=true;

    VerifiedBatteryCommit(Path path,BatterySaveOrder.Store store,byte[] initial){
        this.path=Objects.requireNonNull(path);
        this.store=Objects.requireNonNull(store);
        durable=Objects.requireNonNull(initial).clone();
    }

    /** False only when bytes match the last confirmed generation. */
    boolean publish(byte[] latest)throws Exception{
        byte[] snapshot=Objects.requireNonNull(latest).clone();
        if(verified&&Arrays.equals(snapshot,durable))return false;
        verified=false;
        store.write(path,snapshot.clone());
        byte[] observed=store.read(path);
        if(!Arrays.equals(snapshot,observed))throw new IOException("Battery commit not verified");
        durable=snapshot;
        verified=true;
        return true;
    }
}
