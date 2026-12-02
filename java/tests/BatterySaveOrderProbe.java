package com.gba2apk.game;

import java.io.IOException;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayDeque;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.CompletionException;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.Executor;

public final class BatterySaveOrderProbe {
    static final class Manual implements Executor {
        final ArrayDeque<Runnable> pending=new ArrayDeque<>();
        boolean reject;
        public void execute(Runnable task){
            if(reject){reject=false;throw new java.util.concurrent.RejectedExecutionException("test");}
            pending.add(task);
        }
        void tick(){pending.remove().run();}
    }
    static final class MemStore implements BatterySaveOrder.Store {
        final Map<Path,byte[]> values=new HashMap<>();
        boolean fail;
        public byte[] read(Path key){return values.get(key);}
        public void write(Path key,byte[] data)throws IOException{
            if(fail){fail=false;throw new IOException("replacement not committed");}
            values.put(key,data.clone());
        }
    }
    static void check(boolean ok,String message){if(!ok)throw new AssertionError(message);}
    static boolean done(CompletionStage<?> stage){return stage.toCompletableFuture().isDone();}
    static void equalsByte(CompletionStage<byte[]> stage,int n){
        check(done(stage)&&stage.toCompletableFuture().join()[0]==n,"wrong loaded generation");
    }
    static void fails(CompletionStage<?> stage){
        try{stage.toCompletableFuture().join();throw new AssertionError("missing failure");}
        catch(CompletionException e){check(e.getCause() instanceof IOException,"wrong failure");}
    }
    public static void main(String[] args){
        Path oldPath=Paths.get("battery/subdir/../cart.sav"),newPath=Paths.get("battery/cart.sav"),
            otherPath=Paths.get("battery/other.sav");
        Manual oldGame=new Manual(),io=new Manual();
        MemStore store=new MemStore();
        store.values.put(newPath.toAbsolutePath(),new byte[]{1});
        store.values.put(otherPath.toAbsolutePath(),new byte[]{7});
        BatterySaveOrder order=new BatterySaveOrder(io,store);
        BatterySaveOrder.Capture old=order.reserve(oldPath);
        byte[] snapshot={2};
        oldGame.execute(()->old.captured(snapshot));
        CompletionStage<byte[]> opened=order.read(newPath),unrelated=order.read(otherPath);
        check(io.pending.size()==1&&!done(opened),"same path waits even before old Game capture runs");
        io.tick();equalsByte(unrelated,7);
        oldGame.tick();snapshot[0]=9;
        check(!done(opened),"captured is not committed");
        io.tick();
        check(done(old.outcome())&&!done(opened),"replacement completes before next read");
        io.tick();equalsByte(opened,2);
        opened.toCompletableFuture().join()[0]=8;

        BatterySaveOrder.Capture failing=order.reserve(newPath);
        CompletionStage<byte[]> afterFailure=order.read(oldPath);
        store.fail=true;failing.captured(new byte[]{3});io.tick();
        fails(failing.outcome());check(!done(afterFailure),"failure resolved before read");
        io.tick();equalsByte(afterFailure,2);

        BatterySaveOrder.Capture abandoned=order.reserve(oldPath);
        CompletionStage<byte[]> afterAbandon=order.read(newPath);
        abandoned.failed(new IOException("old game capture canceled"));
        io.tick();fails(abandoned.outcome());io.tick();equalsByte(afterAbandon,2);
        BatterySaveOrder.Capture first=order.reserve(oldPath),second=order.reserve(newPath);
        CompletionStage<byte[]> orderedRead=order.read(newPath);
        second.captured(new byte[]{5});
        check(io.pending.isEmpty(),"second ready capture cannot overtake first reservation");
        first.captured(new byte[]{4});io.tick();
        check(done(first.outcome())&&!done(second.outcome()),"first reservation commits first");
        io.tick();io.tick();equalsByte(orderedRead,5);

        BatterySaveOrder.Capture rejected=order.reserve(oldPath);
        CompletionStage<byte[]> afterRejection=order.read(newPath);
        io.reject=true;rejected.captured(new byte[]{6});
        try{rejected.outcome().toCompletableFuture().join();throw new AssertionError("executor failure swallowed");}
        catch(CompletionException e){
            check(e.getCause() instanceof java.util.concurrent.RejectedExecutionException,"wrong executor failure");
        }
        io.tick();equalsByte(afterRejection,5);
        check(io.pending.isEmpty()&&oldGame.pending.isEmpty(),"no continuation leaked");
        System.out.println("PASS asynchronous battery ordering: commit, write/capture failure, path isolation");
    }
}
