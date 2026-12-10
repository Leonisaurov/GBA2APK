package app.gbamaker.maker;

import java.util.*;

/** Per-game comparison of voluntarily consulted sources. Owned by the UI thread. */
final class CoverComparison<T> {
    enum Source {
        LIBRETRO("Libretro","Arte del editor"),
        WIKIMEDIA("Wikimedia Commons","Imágenes reutilizables");
        final String label,kind;
        Source(String label,String kind){this.label=label;this.kind=kind;}
    }
    static final class Batch<T> {
        final Source source;
        final String query;
        final List<T> items;
        final byte[][] previews;
        String note;
        Batch(Source source,String query,List<T> candidates,String note){
            this.source=source;this.query=query;this.note=note;
            this.items=Collections.unmodifiableList(new ArrayList<>(
                candidates.subList(0,Math.min(CoverSearchPlan.MAX_RESULTS,candidates.size()))));
            previews=new byte[items.size()][];
        }
        void keepPreview(int index,byte[] png){
            if(index>=0 && index<previews.length && png!=null && png.length<=TemplateApk.MAX_ICON_BYTES)previews[index]=png;
        }
    }

    private final LinkedHashMap<Source,Batch<T>> bySource=new LinkedHashMap<>();
    Batch<T> record(Source source,String query,List<T> items,String note){
        Batch<T> batch=new Batch<>(source,query,items,note);
        bySource.put(source,batch);
        return batch;
    }
    void failure(Source source,String query,String note){
        Batch<T> existing=bySource.get(source);
        if(existing==null)record(source,query,Collections.emptyList(),note);
        else existing.note=note+" Se conservan los resultados anteriores.";
    }
    boolean hasConsulted(){return !bySource.isEmpty();}
    List<Batch<T>> groups(){return new ArrayList<>(bySource.values());}
}
