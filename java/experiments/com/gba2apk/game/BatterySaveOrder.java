package com.gba2apk.game;

import java.nio.file.Path;
import java.util.ArrayDeque;
import java.util.HashMap;
import java.util.Map;
import java.util.Objects;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.Executor;

/** Prototype: one shared coordinator, with no filesystem or Android dependency. */
final class BatterySaveOrder {
    interface Store {
        byte[] read(Path path) throws Exception;
        // Backend owns atomic replacement; a failed write must preserve the old generation.
        void write(Path path,byte[] bytes) throws Exception;
    }
    private static final class Item {
        final Path key;
        final CompletableFuture<byte[]> result=new CompletableFuture<>();
        final boolean read;
        byte[] bytes;
        Throwable failure;
        boolean ready;
        Item(Path key,boolean read){this.key=key;this.read=read;this.ready=read;}
    }
    final class Capture {
        private final Item item;
        private Capture(Item item){this.item=item;}
        CompletionStage<Void> outcome(){return item.result.thenApply(bytes->null);}
        void captured(byte[] bytes){supply(item,Objects.requireNonNull(bytes).clone(),null);}
        void failed(Throwable error){supply(item,null,Objects.requireNonNull(error));}
    }
    private static final class Lane {
        final ArrayDeque<Item> queue=new ArrayDeque<>();
        boolean active;
    }
    private final Map<Path,Lane> lanes=new HashMap<>();
    private final Executor io;
    private final Store store;
    BatterySaveOrder(Executor io,Store store){
        this.io=Objects.requireNonNull(io);this.store=Objects.requireNonNull(store);
    }
    private static Path path(Path path){return path.toAbsolutePath().normalize();}
    // Reserve on the old lifecycle owner before scheduling the Game capture.
    Capture reserve(Path path){Item i=new Item(path(path),false);enqueue(i);return new Capture(i);}
    CompletionStage<byte[]> read(Path path){
        Item i=new Item(path(path),true);enqueue(i);
        return i.result.thenApply(bytes->bytes==null?null:bytes.clone());
    }
    private void enqueue(Item item){
        synchronized(this){lanes.computeIfAbsent(item.key,k->new Lane()).queue.addLast(item);}
        pump(item.key);
    }
    private void supply(Item item,byte[] bytes,Throwable failure){
        synchronized(this){
            if(item.ready)throw new IllegalStateException("Capture already completed");
            item.failure=failure;item.bytes=bytes;item.ready=true;
        }
        pump(item.key);
    }
    private void pump(Path path){
        Item item;
        synchronized(this){
            Lane lane=lanes.get(path);
            if(lane==null||lane.active||!lane.queue.peek().ready)return;
            lane.active=true;
            item=lane.queue.peek();
        }
        try{io.execute(()->work(item));}
        catch(java.util.concurrent.RejectedExecutionException rejected){finish(item,null,rejected);}
    }
    private void work(Item item){
        byte[] bytes=null;
        Throwable failure=item.failure;
        if(failure==null){
            try{
                if(item.read)bytes=store.read(item.key);
                else store.write(item.key,item.bytes);
            }catch(Exception error){failure=error;}
        }
        finish(item,bytes,failure);
    }
    private void finish(Item item,byte[] bytes,Throwable failure){
        synchronized(this){
            Lane lane=lanes.get(item.key);
            if(lane.queue.removeFirst()!=item)throw new IllegalStateException("Out-of-order completion");
            lane.active=false;
            if(lane.queue.isEmpty())lanes.remove(item.key);
        }
        // Never run I/O or completion callbacks while the coordinator is locked.
        if(failure==null)item.result.complete(bytes);
        else item.result.completeExceptionally(failure);
        pump(item.key);
    }
}
