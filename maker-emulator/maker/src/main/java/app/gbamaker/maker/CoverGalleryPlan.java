package app.gbamaker.maker;

import java.io.IOException;
import java.util.List;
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

    static <T> void load(List<T> items,BooleanSupplier active,Loader<T> loader,Events<T> events){
        for(int i=0;i<Math.min(CoverSearchPlan.MAX_RESULTS,items.size());i++){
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
                    for(int pending=i+1;pending<Math.min(CoverSearchPlan.MAX_RESULTS,items.size());pending++)
                        if(active.getAsBoolean() && !Thread.currentThread().isInterrupted())
                            events.unavailable(pending,items.get(pending));
                    return;
                }
            }
        }
    }
}
