package com.gba2apk.game;

import java.io.IOException;
import java.util.Objects;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.BooleanSupplier;

/**
 * Installs an independently decoded replacement on the game owner thread.
 * The caller must supply an actual detach check and a side-effect-free
 * decoder. This is not a Game codec and is not wired to Android.
 */
final class OfflineSlotRestore<T> {
    enum Result { BUSY, EMPTY, STALE, RESTORED, RECOVERED }
    private final GamePlayback playback;
    private final InstantSlots slots;
    private final AtomicReference<T> owner;

    OfflineSlotRestore(GamePlayback playback,InstantSlots slots,AtomicReference<T> owner){
        this.playback=Objects.requireNonNull(playback);
        this.slots=Objects.requireNonNull(slots);
        this.owner=Objects.requireNonNull(owner);
    }

    Result restore(int slot,BooleanSupplier isDetached,InstantSlots.PayloadDecoder<T> decoder)throws IOException{
        Objects.requireNonNull(isDetached);
        Objects.requireNonNull(decoder);
        if(!playback.beginOfflineState(isDetached.getAsBoolean()))return Result.BUSY;
        try{
            long generation=playback.offlineForegroundGeneration();
            T expected=Objects.requireNonNull(owner.get(),"current game");
            InstantSlots.Decoded<T> prepared=slots.loadValidated(slot,decoder);
            if(prepared==null)return Result.EMPTY;
            if(!isDetached.getAsBoolean()||!playback.publishOfflineState(generation,owner,expected,prepared.value))
                return Result.STALE;
            return prepared.recovered?Result.RECOVERED:Result.RESTORED;
        }finally{
            playback.endOfflineState();
        }
    }
}
