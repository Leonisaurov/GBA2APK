package app.gbamaker.maker;

import java.io.IOException;
import java.util.BitSet;
import java.util.List;
import java.util.function.IntPredicate;
import java.util.function.BooleanSupplier;

/** No networking itself. Streams a bounded, ordered snapshot while its gallery remains open. */
final class CoverGalleryPlan {
    static final String[] LOCAL_LABELS={"Gema pixelada","Consola de bolsillo","Insignia de iniciales"};
    private CoverGalleryPlan(){}

    static final class Throttled extends IOException {
        Throttled(){super("El catálogo está limitando consultas. Intenta más tarde.");}
    }

    interface Loader<T>{
        byte[] read(T source) throws IOException;
    }

    interface Events<T>{
        void ready(int index,T source,byte[] image);
        void unavailable(int index,T source);
    }

    // Take the selection on the UI thread. Worker threads must not inspect
    // mutable preview/label arrays while other source results are rendering.
    static BitSet pending(byte[][] previews,boolean[] unavailable){
        if(previews.length!=unavailable.length)throw new IllegalArgumentException("thumbnail state");
        BitSet indexes=new BitSet();
        for(int i=0;i<Math.min(CoverSearchPlan.MAX_RESULTS,previews.length);i++)
            if(previews[i]==null&&!unavailable[i])indexes.set(i);
        return indexes;
    }

    static <T> void load(List<T> items,BooleanSupplier active,Loader<T> loader,Events<T> events){
        load(items,index->true,active,loader,events);
    }

    static <T> void load(List<T> items,IntPredicate requested,BooleanSupplier active,Loader<T> loader,Events<T> events){
        final int limit=Math.min(CoverSearchPlan.MAX_RESULTS,items.size());
        for(int i=0;i<limit;i++){
            if(!requested.test(i))continue;
            if(!active.getAsBoolean() || Thread.currentThread().isInterrupted())return;
            T item=items.get(i);
            try {
                byte[] png=loader.read(item);
                if(!active.getAsBoolean() || Thread.currentThread().isInterrupted())return;
                events.ready(i,item,png);
            } catch(IOException | RuntimeException failure) {
                if(!active.getAsBoolean() || Thread.currentThread().isInterrupted())return;
                events.unavailable(i,item);
                if(failure instanceof Throttled){
                    for(int pending=i+1;pending<limit;pending++)
                        if(requested.test(pending)&&active.getAsBoolean()&&!Thread.currentThread().isInterrupted())
                            events.unavailable(pending,items.get(pending));
                    return;
                }
            }
        }
    }
}
