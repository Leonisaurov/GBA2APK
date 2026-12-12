package com.gitsnup.mgbaandroid;

import java.util.ArrayList;
import java.util.List;

public final class CheatSelectionSessionTest {
    private static void ok(boolean condition){if(!condition)throw new AssertionError();}
    private static CheatCatalog.Entry row(int n){
        return new CheatCatalog.Entry((n%2==0?"Puntos ":"Vidas ")+n,0,String.format("%08X 0001",0x02000000+n));
    }
    private static void provenance() throws Exception {
        String code="02000000 0001";
        CheatCatalog.Entry a=new CheatCatalog.Entry("Puntos",0,code,"Origen A · Región ES · rev. 1");
        CheatCatalog.Entry b=new CheatCatalog.Entry("Puntos",0,code,"Origen B · Región ES · rev. 1");
        CheatCatalog.Entry edition=new CheatCatalog.Entry("Puntos",0,code,"Origen A · Región EN · rev. 0");
        CheatCatalog.Entry implementation=new CheatCatalog.Entry("Puntos",0,"02000000 0002",a.source);
        List<CheatCatalog.Entry> offers=java.util.Arrays.asList(a,b,edition,implementation);
        CheatSelectionSession s=new CheatSelectionSession(offers);
        s.toggle(b);ok(s.has(b)&&!s.has(a)&&!s.has(edition)&&!s.allSelected(offers));
        s.toggle(edition); s.toggle(b); ok(!s.has(b)&&s.has(edition)&&s.size()==1);
        s.clear();s.toggle(b);s.selectAll(offers);
        ok(s.allSelected(offers)&&s.size()==4&&s.selected().get(0)==b);
        StoredCheats saved=new StoredCheats();
        for(CheatCatalog.Entry e:s.selected())saved.add(e.format,e.name,e.codes,e.source);
        saved=StoredCheats.decode(saved.encode());
        ok(saved.entries().size()==2&&saved.find(0,code).source.equals(b.source));
        ok(saved.find(0,implementation.codes).source.equals(a.source));
        String instructions="02000000 00000001\n02000004 00000002";
        long ordered=saved.add(1,"Puntos",instructions,a.source).id;
        ok(saved.add(2,"Puntos",instructions,b.source).id!=ordered);
        ok(saved.add(1,"Puntos","02000004 00000002\n02000000 00000001",a.source).id!=ordered);
        s.clear();s.toggle(b);
        ok(s.replace(java.util.Arrays.asList(edition,a,implementation))==1&&s.size()==0&&!s.has(a)&&!s.has(edition));
        s.replace(offers);s.toggle(b);s.toggle(a);
        CheatCatalog.Entry renamed=new CheatCatalog.Entry("Puntuación",0,code,b.source);
        ok(s.replace(java.util.Arrays.asList(edition,a,implementation,renamed))==0&&s.selected().get(0)==renamed);
        CheatCatalog.Entry ambiguous=new CheatCatalog.Entry("Otro título",0,code,b.source);
        s.toggle(renamed);s.replace(java.util.Arrays.asList(edition,a,implementation,renamed,ambiguous));
        s.toggle(ambiguous);
        ok(s.has(ambiguous)&&!s.has(renamed)&&s.has(a));
        ok(s.replace(java.util.Arrays.asList(edition,a,implementation,renamed))==1&&!s.has(renamed));
        s.toggle(renamed);
        ok(s.replace(java.util.Arrays.asList(edition,a,implementation,b,ambiguous))==1&&!s.has(b)&&!s.has(ambiguous));
    }
    public static void main(String[] args)throws Exception{
        List<CheatCatalog.Entry> all=new ArrayList<>(),early=new ArrayList<>();
        for(int i=0;i<257;i++){
            CheatCatalog.Entry e=row(i);all.add(e);
            if(CheatBatch.matches(e,"Puntos",0))early.add(e);
        }
        CheatSelectionSession state=new CheatSelectionSession(all);
        state.selectAll(early);ok(state.size()==129&&state.allSelected(early)&&!state.allSelected(all));
        state.selectAll(all);ok(state.size()==257&&state.allSelected(all));
        state.selectAll(all);ok(state.size()==257);
        state.query="Puntos";state.format=1;state.filtersOpen=true;state.firstVisible=30;state.scrollTop=-9;
        List<CheatCatalog.Entry> changed=new ArrayList<>(all.subList(1,all.size()));
        CheatCatalog.Entry first=changed.get(0),replacement=new CheatCatalog.Entry("Nueva descripción",first.format,first.codes,first.source);
        changed.set(0,replacement);
        ok(state.replace(changed)==1&&state.size()==256&&state.has(replacement)&&!state.has(all.get(0)));
        ok(state.selected().contains(replacement)&&!state.selected().contains(first));
        ok(state.query.equals("Puntos")&&state.format==1&&state.filtersOpen&&state.firstVisible==30&&state.scrollTop==-9);
        state.toggle(replacement);ok(state.size()==255&&!state.has(replacement));
        state.toggle(replacement);ok(state.size()==256&&state.has(replacement));
        state.clear();ok(state.selected().isEmpty()&&!state.allSelected(early)&&!state.allSelected(java.util.Collections.emptyList()));
        provenance();
        System.out.println("PASS source-separated picker, byte-identical save dedup, safe refresh; 257 selections, filtered select-all, global clear, retained draft and safe refresh reconciliation");
    }
}
