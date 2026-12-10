package com.gitsnup.mgbaandroid;

import java.util.*;

/** A draft is stored per cart/catalogue, not per visible filtered row. */
final class CheatSelectionSession {
    List<CheatCatalog.Entry> entries;
    String query="";
    int format=0, firstVisible, scrollTop;
    boolean filtersOpen;
    private final Map<String,CheatCatalog.Entry> selected=new LinkedHashMap<>();
    CheatSelectionSession(List<CheatCatalog.Entry> rows){entries=new ArrayList<>(rows);}
    int size(){return selected.size();}
    boolean has(CheatCatalog.Entry row){return selected.containsKey(CheatBatch.key(row));}
    boolean allSelected(List<CheatCatalog.Entry> rows){
        if(rows.isEmpty())return false;
        for(CheatCatalog.Entry row:rows)if(!has(row))return false;
        return true;
    }
    void toggle(CheatCatalog.Entry row){
        String key=CheatBatch.key(row);
        if(selected.containsKey(key))selected.remove(key);else selected.put(key,row);
    }
    void selectAll(List<CheatCatalog.Entry> shown){
        for(CheatCatalog.Entry row:shown)selected.putIfAbsent(CheatBatch.key(row),row);
    }
    void clear(){selected.clear();}
    List<CheatCatalog.Entry> selected(){return new ArrayList<>(selected.values());}
    int replace(List<CheatCatalog.Entry> rows){
        Map<String,CheatCatalog.Entry> active=new java.util.HashMap<>();
        for(CheatCatalog.Entry row:rows)active.putIfAbsent(CheatBatch.key(row),row);
        int before=selected.size();
        selected.entrySet().removeIf(row->!active.containsKey(row.getKey()));
        selected.replaceAll((key,old)->active.get(key));
        entries=new ArrayList<>(rows);
        return before-selected.size();
    }
}
