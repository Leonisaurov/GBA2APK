package app.gbamaker.maker;

import java.util.*;

/** Per-game comparison of voluntarily consulted sources. Owned by the UI thread. */
final class CoverComparison<T> {
    enum State { READY,EMPTY,FAILED }
    static final class Batch<T> {
        final CoverProvider source;
        final String query;
        final List<T> items;
        final byte[][] previews;
        String note;
        State state;
        Batch(CoverProvider source,String query,List<T> candidates,String note){
            this.source=source;this.query=query;this.note=note;
            this.items=Collections.unmodifiableList(new ArrayList<>(
                candidates.subList(0,Math.min(CoverSearchPlan.MAX_RESULTS,candidates.size()))));
            previews=new byte[items.size()][]; state=items.isEmpty()?State.EMPTY:State.READY;
        }
        void keepPreview(int index,byte[] png){
            if(index>=0 && index<previews.length && png!=null && png.length<=TemplateApk.MAX_ICON_BYTES)previews[index]=png;
        }
    }

    private final EnumMap<CoverProvider,Batch<T>> bySource=new EnumMap<>(CoverProvider.class);
    private boolean explicitSearchSubmitted;
    void beginSearch(Map<CoverProvider,String> selected,boolean explicit){
        // A filter submission is the whole current search, not an addition.
        // Inactive provider cards must disappear before any new callback.
        if(selected.isEmpty())return;
        // Keep the user's source choice even if they dismiss before results.
        if(explicit)explicitSearchSubmitted=true;
        bySource.keySet().retainAll(selected.keySet());
        for(Map.Entry<CoverProvider,String> request:selected.entrySet())
            begin(request.getKey(),request.getValue());
    }
    private void begin(CoverProvider source,String query){
        Batch<T> previous=bySource.get(source);
        // A stale thumbnail from another title, region or theme must not
        // remain selectable while the new request is running.
        if(previous!=null&&!previous.query.equals(query))bySource.remove(source);
    }
    Batch<T> record(CoverProvider source,String query,List<T> items,String note){
        Batch<T> batch=new Batch<>(source,query,items,note);
        bySource.put(source,batch);
        return batch;
    }
    void failure(CoverProvider source,String query,String note){
        Batch<T> existing=bySource.get(source);
        if(existing==null||!existing.query.equals(query))
            existing=record(source,query,Collections.emptyList(),note);
        else existing.note=existing.items.isEmpty()?note:note+" Se conservan los resultados anteriores.";
        existing.state=State.FAILED;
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
        if(hasConsulted())return "Sin portadas en línea";
        return explicitSearchSubmitted?"Filtros guardados. Usa Filtros para volver a buscar.":"";
    }
    boolean hasConsulted(){return !bySource.isEmpty();}
    boolean shouldAutoloadDefault(){return !explicitSearchSubmitted&&!hasConsulted();}
    List<Batch<T>> groups(){return new ArrayList<>(bySource.values());}
}
