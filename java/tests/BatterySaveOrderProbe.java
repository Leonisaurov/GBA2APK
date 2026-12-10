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
        boolean fail,failRead;
        public byte[] read(Path key)throws IOException{
            if(failRead){failRead=false;throw new IOException("modeled corrupt save");}
            return values.get(key);
        }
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
    private static void recreatedStartup(){
        Path path=Paths.get("battery/cart.sav");
        Manual lifecycle=new Manual(),io=new Manual();
        MemStore backend=new MemStore();
        BatterySaveOrder order=new BatterySaveOrder(io,backend);
        BatteryStartupOwner gate=new BatteryStartupOwner(order,lifecycle);
        int[] loaded={0},failed={0};
        BatterySaveOrder.Capture finalSave=order.reserve(path);
        BatteryStartupOwner.Ticket old=gate.start(path,(save,error)->{
            throw new AssertionError("departed owner tried to start a game");
        });
        check(io.pending.isEmpty()&&lifecycle.pending.isEmpty(),"no UI read before final capture");
        finalSave.captured(new byte[]{3});
        io.tick();io.tick(); // retiring before or after I/O both forbid publication
        gate.retire(old);
        BatteryStartupOwner.Ticket latest=gate.start(path,(save,error)->{
            check(error==null&&save[0]==3,"replacement did not get previous owner's commit");
            loaded[0]++;
        });
        gate.retire(old); // delayed destruction cannot invalidate latest
        io.tick();
        check(loaded[0]==0&&lifecycle.pending.size()==2,"publication runs only on owner executor");
        lifecycle.tick();lifecycle.tick();
        check(loaded[0]==1,"latest starts once, stale success ignored");
        gate.retire(latest);

        backend.failRead=true;
        gate.start(path,(save,error)->{throw new AssertionError("superseded read error reached UI");});
        io.tick(); // callback pending with failure
        gate.start(path,(save,error)->{
            check(error==null&&save[0]==3,"new success after stale read error");
            loaded[0]++;
        });
        io.tick();lifecycle.tick();lifecycle.tick();
        check(loaded[0]==2,"superseded error cannot replace current game");
        backend.failRead=true;
        gate.start(path,(save,error)->{
            check(save==null&&error!=null,"current read failure is surfaced, not treated as no save");
            failed[0]++;
        });
        io.tick();lifecycle.tick();
        check(failed[0]==1&&lifecycle.pending.isEmpty(),"current error publishes once");
        gate.start(Paths.get("battery/missing.sav"),(save,error)->{
            check(save==null&&error==null,"missing new save is an ordinary empty start");
            loaded[0]++;
        });
        io.tick();lifecycle.tick();
        check(loaded[0]==3,"missing save and read error are distinct outcomes");
    }
    private static void verifiedDirtyMarker()throws Exception{
        class SilentBackend implements BatterySaveOrder.Store {
            int writes;
            byte[] disk={1,2,3};
            boolean failRead;
            public byte[] read(Path path)throws IOException{
                if(failRead){failRead=false;throw new IOException("readback failed");}
                return disk.clone();
            }
            public void write(Path path,byte[] data){
                writes++;
                if(writes==1)return; // replacement failed but backend returned normally
                if(writes==2){disk=data.clone();disk[1]^=1;return;} // correct size, different payload
                disk=data.clone();
            }
        }
        SilentBackend backend=new SilentBackend();
        byte[] target={4,5,6};
        VerifiedBatteryCommit marker=new VerifiedBatteryCommit(Paths.get("cart.sav"),backend,backend.disk);
        for(int i=0;i<3;i++){
            if(i==2)backend.failRead=true;
            try{marker.publish(target);throw new AssertionError("unverified commit marked clean");}
            catch(IOException expected){
                check(backend.writes==i+1,"unchanged request not retried after failed verification");
            }
        }
        check(marker.publish(target)&&backend.writes==4,"verified same-byte retry not written");
        check(!marker.publish(new byte[]{4,5,6})&&backend.writes==4,"confirmed commit should be skipped");
        target[1]=0;
        check(marker.publish(target)&&backend.writes==5&&backend.disk[1]==0,
            "caller alias must not mutate confirmed generation");
        backend.failRead=true;
        try{marker.publish(new byte[]{9,9,9});throw new AssertionError("failed readback");}
        catch(IOException expected){check(backend.disk[0]==9,"test needs uncertain replacement");}
        check(marker.publish(target)&&backend.writes==7&&backend.disk[0]==4,
            "reverting to previous generation must not skip after uncertainty");
        System.out.println("PASS battery dirty marker: silent failure, equal-length corruption, failed read, verified retry");
    }
    public static void main(String[] args)throws Exception{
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
        recreatedStartup();
        verifiedDirtyMarker();
        System.out.println("PASS asynchronous battery ordering and recreation publication: commit, failure, path isolation, stale callbacks");
    }
}
