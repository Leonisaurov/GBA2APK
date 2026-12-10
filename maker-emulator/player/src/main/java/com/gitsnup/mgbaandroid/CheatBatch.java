package com.gitsnup.mgbaandroid;

import java.text.Normalizer;
import java.util.*;

/** Filter and batch planning independent of Android and of the emulator owner. */
final class CheatBatch {
    static final int LIMIT=16;
    static String key(CheatCatalog.Entry entry){return key(entry.format,entry.codes);}
    static String key(int format,String codes){return format+":"+codes;}

    static boolean matches(CheatCatalog.Entry entry,String query,int format){
        if(format>=0&&entry.format!=format)return false;
        return matchesText(entry.name+" "+entry.source,query);
    }
    static boolean matchesText(String text,String query){
        String hay=plain(text);
        for(String token:plain(query).split(" "))if(!token.isEmpty()&&!hay.contains(token))return false;
        return true;
    }
    private static String plain(String s){
        return Normalizer.normalize(s,Normalizer.Form.NFD).replaceAll("\\p{M}+","")
            .toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+"," ").trim();
    }

    static final class Selection {
        private final LinkedHashMap<String,CheatCatalog.Entry> entries=new LinkedHashMap<>();
        int size(){return entries.size();}
        boolean has(CheatCatalog.Entry e){return entries.containsKey(key(e));}
        boolean set(CheatCatalog.Entry e,boolean on){
            String k=key(e);
            if(!on){entries.remove(k);return true;}
            if(entries.containsKey(k))return true;
            if(entries.size()==LIMIT)return false;
            entries.put(k,e);return true;
        }
        List<CheatCatalog.Entry> selected(){return new ArrayList<>(entries.values());}
    }

    interface Validate {
        /** Must validate using the idle owner and leave accepted codes OFF. */
        int disabled(int slot,CheatCatalog.Entry e);
    }
    static final class Added {
        final int slot;final CheatCatalog.Entry entry;
        Added(int slot,CheatCatalog.Entry entry){this.slot=slot;this.entry=entry;}
    }
    static final class Result {
        final List<Added> added=new ArrayList<>();
        int duplicates,invalid,full;
        boolean interrupted;
    }
    static Result importSelected(List<CheatCatalog.Entry> selection,List<Integer> free,Set<String> existing,Validate check){
        Result out=new Result();
        Set<String> seen=new HashSet<>(existing);
        for(CheatCatalog.Entry e:selection){
            if(!seen.add(key(e))){out.duplicates++;continue;}
            if(out.added.size()>=free.size()){out.full++;continue;}
            int slot=free.get(out.added.size());
            int result=check.disabled(slot,e);
            if(result==-2){out.interrupted=true;break;}
            if(result!=0){out.invalid++;continue;}
            out.added.add(new Added(slot,e));
        }
        return out;
    }
    private CheatBatch(){}
}
