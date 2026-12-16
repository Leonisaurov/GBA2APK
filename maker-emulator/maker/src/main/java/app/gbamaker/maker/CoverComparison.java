package app.gbamaker.maker;

import java.util.*;
import java.util.function.BiPredicate;

/** Per-game comparison of voluntarily consulted sources. Owned by the UI thread. */
final class CoverComparison<T> {
    enum State { READY,EMPTY,FAILED }
    enum Failure {
        UNAVAILABLE("Fuente no disponible"), TIMEOUT("La fuente tardó demasiado"),
        RATE_LIMITED("Límite de consultas; reintenta más tarde");

        final String description;
        Failure(String description){this.description=description;}
        static Failure from(Exception trouble){
            if(trouble instanceof CoverGalleryPlan.Throttled)return RATE_LIMITED;
            if(trouble instanceof java.net.SocketTimeoutException)return TIMEOUT;
            return UNAVAILABLE;
        }
    }
    static final class Batch<T> {
        final CoverProvider source;
        final String query;
        final List<T> items;
        final byte[][] previews;
        private final String resultNote;
        String note;
        State state;
        private Failure failure;
        boolean canFetchPreviews(){return failure!=Failure.RATE_LIMITED;}
        String heading(){
            String suffix=state==State.FAILED?(note==null?Failure.UNAVAILABLE.description:note):
                items.isEmpty()?(note==null?"Sin resultados":"Sin resultados · "+note):note;
            return suffix==null?source.label:source.label+" · "+suffix;
        }
        Batch(CoverProvider source,String query,List<T> candidates,String note){
            this.source=source;this.query=query;this.resultNote=note;this.note=note;
            this.items=Collections.unmodifiableList(new ArrayList<>(
                candidates.subList(0,Math.min(CoverSearchPlan.MAX_RESULTS,candidates.size()))));
            previews=new byte[items.size()][]; state=items.isEmpty()?State.EMPTY:State.READY;
        }
        void keepPreview(int index,byte[] png){
            if(index>=0 && index<previews.length && png!=null && png.length<=TemplateApk.MAX_ICON_BYTES)previews[index]=png;
        }
    }

    private final BiPredicate<T,T> samePreview;
    CoverComparison(){this(Objects::equals);}
    CoverComparison(BiPredicate<T,T> samePreview){this.samePreview=Objects.requireNonNull(samePreview);}
    private final EnumMap<CoverProvider,Batch<T>> bySource=new EnumMap<>(CoverProvider.class);
    private final EnumSet<CoverProvider> awaiting=EnumSet.noneOf(CoverProvider.class);
    boolean isCurrent(Batch<T> batch){return bySource.get(batch.source)==batch;}
    boolean isCurrentPreview(Batch<T> batch,int index,T item,byte[] image){
        // Exactly the visual the user chose, not whichever card now occupies its index.
        return image!=null&&isCurrent(batch)&&index>=0&&index<batch.items.size()
            &&batch.items.get(index)==item&&batch.previews[index]==image;
    }
    boolean canLoadPreviews(Batch<T> batch){
        return isCurrent(batch)&&!awaiting.contains(batch.source)&&batch.canFetchPreviews();
    }
    boolean thumbnailThrottled(Batch<T> batch){
        if(!canLoadPreviews(batch))return false;
        failure(batch.source,batch.query,Failure.RATE_LIMITED);
        return true;
    }
    static final class Search { private Search(){} }
    private Search search;
    Search beginSearch(Map<CoverProvider,String> selected){
        search=new Search();
        awaiting.clear();
        awaiting.addAll(selected.keySet());
        // A filter submission is the whole current search, not an addition.
        // Inactive provider cards must disappear before any new callback.
        bySource.keySet().retainAll(selected.keySet());
        for(Map.Entry<CoverProvider,String> request:selected.entrySet())
            begin(request.getKey(),request.getValue());
        return search;
    }
    void cancelSearch(Search lease){
        if(lease==null||lease!=search)return;
        search=null;
        // Old exact-query cards are still eligible for already approved
        // thumbnails; cancelled network work must not leave them pending.
        awaiting.clear();
    }
    private void begin(CoverProvider source,String query){
        Batch<T> previous=bySource.get(source);
        // A stale thumbnail from another title, region or theme must not
        // remain selectable while the new request is running.
        if(previous!=null&&!previous.query.equals(query))bySource.remove(source);
    }
    Batch<T> record(CoverProvider source,String query,List<T> items,String note){
        Batch<T> batch=new Batch<>(source,query,items,note);
        Batch<T> before=bySource.get(source);
        if(before!=null&&before.query.equals(query)){
            // The provider may reorder results. Retain only one clear match
            // of both snapshots; never reuse by position, title alone or source.
            for(int i=0;i<batch.items.size();i++){
                T candidate=batch.items.get(i);
                int from=uniqueIndex(before.items,candidate);
                if(from>=0&&uniqueIndex(batch.items,candidate)==i)
                    batch.keepPreview(i,before.previews[from]);
            }
        }
        bySource.put(source,batch);
        awaiting.remove(source);
        return batch;
    }
    private int uniqueIndex(List<T> items,T candidate){
        int found=-1;
        for(int i=0;i<items.size();i++)if(samePreview.test(items.get(i),candidate)){
            if(found>=0)return -1;
            found=i;
        }
        return found;
    }
    void failure(CoverProvider source,String query,Failure reason){
        failure(source,query,reason.description);
        bySource.get(source).failure=reason;
    }
    void failure(CoverProvider source,String query,String note){
        Batch<T> existing=bySource.get(source);
        if(existing==null||!existing.query.equals(query))
            existing=record(source,query,Collections.emptyList(),null);
        existing.note=existing.items.isEmpty()?note:note+" Se conservan los resultados anteriores."
            +(existing.resultNote==null?"":" · "+existing.resultNote);
        awaiting.remove(source);
        existing.state=State.FAILED;
        existing.failure=null;
    }
    String status(int ready,int waiting,int unavailable,int pending){
        int failed=0;
        for(Batch<T> batch:bySource.values())if(batch.state==State.FAILED)failed++;
        String blocked=failed==1?"1 fuente no disponible":failed+" fuentes no disponibles";
        if(ready>0){
            String found=ready==1?"1 portada":"Portadas: "+ready;
            return failed==0?found:found+" · "+blocked;
        }
        if(pending>0)return "Buscando portadas…";
        if(waiting>0)return "Cargando miniaturas…";
        if(unavailable>0)return "No se pudieron cargar las miniaturas"+(failed==0?"":" · "+blocked);
        if(failed>0)return failed==bySource.size()?"No se pudo consultar ninguna fuente":
            "Sin coincidencias · "+blocked;
        return !bySource.isEmpty()?"Sin portadas en línea":"";
    }
    boolean hasConsulted(){return !bySource.isEmpty();}
    List<Batch<T>> groups(){return new ArrayList<>(bySource.values());}
}
