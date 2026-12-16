package com.gitsnup.mgbaandroid;

import java.text.Normalizer;
import java.util.*;

/** Filter and batch planning independent of Android and of the emulator owner. */
final class CheatBatch {
    static final int LIMIT=16;
    static String key(CheatCatalog.Entry entry){return key(entry.format,entry.codes);}
    static String key(int format,String codes){return format+":"+codes;}

    // Revision/date are transport metadata, not a change to selectable rows.
    // Keep order and provenance: two providers may implement the same trick differently.
    static boolean sameCatalogContent(String heading,String diagnosis,String empty,int unsupported,List<CheatCatalog.Entry> rows,
            String otherHeading,String otherDiagnosis,String otherEmpty,int otherUnsupported,List<CheatCatalog.Entry> other){
        if(!Objects.equals(heading,otherHeading)||!Objects.equals(diagnosis,otherDiagnosis)||
           !Objects.equals(empty,otherEmpty)||unsupported!=otherUnsupported||rows.size()!=other.size())return false;
        for(int i=0;i<rows.size();i++){
            CheatCatalog.Entry a=rows.get(i),b=other.get(i);
            if(!key(a).equals(key(b))||!a.name.equals(b.name)||!a.source.equals(b.source))return false;
        }
        return true;
    }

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
        // Fold Latin accents and character width, but preserve other scripts
        // and their marks (e.g. Japanese voicing) as searchable text.
        String folded=Normalizer.normalize(s,Normalizer.Form.NFKD).replaceAll("(?<=[A-Za-z])\\p{M}+","")
            .toLowerCase(Locale.ROOT);
        // Compose marks before substring matching: ホ must not match ポ.
        return Normalizer.normalize(folded,Normalizer.Form.NFC).replaceAll("[^\\p{L}\\p{M}\\p{N}]+"," ").trim();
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
