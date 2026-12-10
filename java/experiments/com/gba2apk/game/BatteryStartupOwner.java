package com.gba2apk.game;

import java.nio.file.Path;
import java.util.Objects;
import java.util.concurrent.Executor;
import java.util.function.BiConsumer;

/** Experimental publication gate, confined to a single serial lifecycle executor. */
final class BatteryStartupOwner {
    static final class Ticket { private Ticket(){} }
    private final BatterySaveOrder order;
    private final Executor lifecycle;
    private Ticket pending;
    BatteryStartupOwner(BatterySaveOrder order,Executor lifecycle){
        this.order=Objects.requireNonNull(order);
        this.lifecycle=Objects.requireNonNull(lifecycle);
    }
    /** Call from the lifecycle owner. Executor must queue publication, not run it inline. */
    Ticket start(Path path,BiConsumer<byte[],Throwable> publish){
        Objects.requireNonNull(publish);
        Ticket ticket=new Ticket();
        pending=ticket;
        order.read(path).whenCompleteAsync((bytes,error)->{
            if(pending!=ticket)return;
            pending=null;
            publish.accept(bytes,error);
        },lifecycle);
        return ticket;
    }
    /** Invalidate only the departing owner. Storage activity is never canceled. */
    void retire(Ticket ticket){if(pending==ticket)pending=null;}
}
