package app.gbamaker.maker;

import java.io.IOException;
import java.util.List;
import java.util.function.BooleanSupplier;
import java.util.function.IntPredicate;

/** No networking itself. Streams a bounded, ordered snapshot while its gallery remains open. */
final class CoverGalleryPlan {
    static final String[] LOCAL_LABELS={"Gema pixelada","Consola de bolsillo","Insignia de iniciales"};
    private CoverGalleryPlan(){}

    static final class Throttled extends IOException {
        Throttled(){super("El catálogo está limitando consultas. Intenta más tarde.");}
    }

    // GitHub returns 403 for ordinary refusals as well as exhausted quotas.
    // Distinguish only the explicit rate-limit headers; the caller still
    // decides whether its existing local index can satisfy the request.
    static void requireGithubIndexResponse(int status, String remaining, String retryAfter) throws IOException {
        if(status==429 || status==403 && ("0".equals(remaining) ||
                retryAfter!=null && !retryAfter.trim().isEmpty()))throw new Throttled();
        if(status!=200)throw new IOException("El catálogo de Libretro respondió HTTP "+status+".");
    }

    interface Loader<T>{
        byte[] read(T source) throws IOException;
    }

    interface Events<T>{
        void ready(int index,T source,byte[] image);
        void unavailable(int index,T source);
        default void throttled(){}
    }

    static <T> void load(List<T> items,BooleanSupplier active,Loader<T> loader,Events<T> events){
        load(items,index->true,active,loader,events);
    }

    static <T> void load(List<T> items,IntPredicate needsPreview,BooleanSupplier active,Loader<T> loader,Events<T> events){
        for(int i=0;i<Math.min(CoverSearchPlan.MAX_RESULTS,items.size());i++){
            if(!active.getAsBoolean() || Thread.currentThread().isInterrupted())return;
            if(!needsPreview.test(i))continue;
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
                        if(needsPreview.test(pending) && active.getAsBoolean() && !Thread.currentThread().isInterrupted())
                            events.unavailable(pending,items.get(pending));
                    if(active.getAsBoolean()&&!Thread.currentThread().isInterrupted())events.throttled();
                    return;
                }
            }
        }
    }
}
