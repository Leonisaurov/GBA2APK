package com.gitsnup.mgbaandroid;

import java.util.*;

/** A draft is stored per cart/catalogue, not per visible filtered row. */
final class CheatSelectionSession {
    List<CheatCatalog.Entry> entries;
    String query="";
    int format=0, firstVisible, scrollTop;
    boolean filtersOpen;
    private final Map<List<String>,CheatCatalog.Entry> selected=new LinkedHashMap<>();

    // In the picker, identical payloads from different providers/editions are
    // distinct offers. Only the stored library deduplicates the actual code.
    private static List<String> originKey(CheatCatalog.Entry row){
        return Arrays.asList(CheatBatch.key(row),row.source);
    }
    private static Map<List<String>,CheatCatalog.Entry> uniqueByOrigin(List<CheatCatalog.Entry> rows){
        Map<List<String>,CheatCatalog.Entry> unique=new HashMap<>();
        for(CheatCatalog.Entry row:rows){
            List<String> key=originKey(row);
            if(!unique.containsKey(key))unique.put(key,row);
            else{
                CheatCatalog.Entry previous=unique.get(key);
                if(previous!=null&&!CheatCatalog.offerKey(previous).equals(CheatCatalog.offerKey(row)))unique.put(key,null);
            }
        }
        return unique;
    }
    CheatSelectionSession(List<CheatCatalog.Entry> rows){entries=new ArrayList<>(rows);}
    int size(){return selected.size();}
    boolean has(CheatCatalog.Entry row){return selected.containsKey(CheatCatalog.offerKey(row));}
    boolean allSelected(List<CheatCatalog.Entry> rows){
        if(rows.isEmpty())return false;
        for(CheatCatalog.Entry row:rows)if(!has(row))return false;
        return true;
    }
    void toggle(CheatCatalog.Entry row){
        List<String> key=CheatCatalog.offerKey(row);
        if(selected.containsKey(key))selected.remove(key);else selected.put(key,row);
    }
    void selectAll(List<CheatCatalog.Entry> shown){
        for(CheatCatalog.Entry row:shown)selected.putIfAbsent(CheatCatalog.offerKey(row),row);
    }
    void clear(){selected.clear();}
    List<CheatCatalog.Entry> selected(){return new ArrayList<>(selected.values());}
    int replace(List<CheatCatalog.Entry> rows){
        Map<List<String>,CheatCatalog.Entry> active=new HashMap<>();
        for(CheatCatalog.Entry row:rows)active.putIfAbsent(CheatCatalog.offerKey(row),row);
        Map<List<String>,CheatCatalog.Entry> oldOrigins=uniqueByOrigin(entries),newOrigins=uniqueByOrigin(rows);
        int before=selected.size();
        List<CheatCatalog.Entry> previous=selected();
        selected.clear();
        for(CheatCatalog.Entry old:previous){
            CheatCatalog.Entry next=active.get(CheatCatalog.offerKey(old));
            List<String> origin=originKey(old);
            // A title-only correction can follow the same source if there is
            // only one possible row on both sides. Never move to a different source.
            if(next==null&&oldOrigins.get(origin)!=null)next=newOrigins.get(origin);
            if(next!=null)selected.putIfAbsent(CheatCatalog.offerKey(next),next);
        }
        entries=new ArrayList<>(rows);
        return before-selected.size();
    }
}
