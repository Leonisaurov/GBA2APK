package com.gitsnup.mgbaandroid;

import java.util.*;

/** A draft is stored per cart/catalogue, not per visible filtered row. */
final class CheatSelectionSession {
    List<CheatCatalog.Entry> entries;
    String query="";
    int format=0, firstVisible, scrollTop;
    boolean filtersOpen;
    private final Map<List<String>,CheatCatalog.Entry> selected=new LinkedHashMap<>();
    // Rows retain their identity in the picker. Only the saved library
    // deduplicates by format + instructions, keeping the chosen attribution.
    private static List<String> rowKey(CheatCatalog.Entry row){
        return Arrays.asList(CheatBatch.key(row),row.name,row.source);
    }
    CheatSelectionSession(List<CheatCatalog.Entry> rows){entries=new ArrayList<>(rows);}
    int size(){return selected.size();}
    boolean has(CheatCatalog.Entry row){return selected.containsKey(rowKey(row));}
    boolean allSelected(List<CheatCatalog.Entry> rows){
        if(rows.isEmpty())return false;
        for(CheatCatalog.Entry row:rows)if(!has(row))return false;
        return true;
    }
    void toggle(CheatCatalog.Entry row){
        List<String> key=rowKey(row);
        if(selected.containsKey(key))selected.remove(key);else selected.put(key,row);
    }
    void selectAll(List<CheatCatalog.Entry> shown){
        for(CheatCatalog.Entry row:shown)selected.putIfAbsent(rowKey(row),row);
    }
    void toggleVisible(List<CheatCatalog.Entry> shown){
        if(allSelected(shown)){
            for(CheatCatalog.Entry row:shown)selected.remove(rowKey(row));
        }else selectAll(shown);
    }
    int hiddenSelectionCount(List<CheatCatalog.Entry> shown){
        Set<List<String>> visibleSelected=new HashSet<>();
        for(CheatCatalog.Entry row:shown){
            List<String> key=rowKey(row);
            if(selected.containsKey(key))visibleSelected.add(key);
        }
        return selected.size()-visibleSelected.size();
    }
    void clear(){selected.clear();}
    List<CheatCatalog.Entry> selected(){return new ArrayList<>(selected.values());}
    int replace(List<CheatCatalog.Entry> rows){
        Map<List<String>,CheatCatalog.Entry> active=new HashMap<>();
        for(CheatCatalog.Entry row:rows)active.putIfAbsent(rowKey(row),row);
        int before=selected.size();
        selected.entrySet().removeIf(row->!active.containsKey(row.getKey()));
        selected.replaceAll((key,old)->active.get(key));
        entries=new ArrayList<>(rows);
        return before-selected.size();
    }
}
