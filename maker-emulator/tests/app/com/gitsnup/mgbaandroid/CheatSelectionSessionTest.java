package com.gitsnup.mgbaandroid;

import java.util.ArrayList;
import java.util.List;

public final class CheatSelectionSessionTest {
    private static void ok(boolean condition){if(!condition)throw new AssertionError();}
    private static CheatCatalog.Entry row(int n){
        return new CheatCatalog.Entry((n%2==0?"Puntos ":"Vidas ")+n,0,String.format("%08X 0001",0x02000000+n));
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
        state.query="Puntos";state.format=1;state.filtersOpen=true;state.rememberViewport(all,30,-9);
        List<CheatCatalog.Entry> changed=new ArrayList<>(all.subList(1,all.size()));
        CheatCatalog.Entry first=changed.get(0),replacement=new CheatCatalog.Entry("Nueva descripción",first.format,first.codes,"Version 2");
        changed.set(0,replacement);
        ok(state.replace(changed)==2&&state.size()==255&&!state.has(replacement)&&!state.has(all.get(0)));
        ok(!state.selected().contains(replacement)&&!state.selected().contains(first));
        ok(state.query.equals("Puntos")&&state.format==1&&state.filtersOpen&&java.util.Arrays.equals(state.viewport(changed),new int[]{29,-9}));
        state.toggle(replacement);ok(state.size()==256&&state.has(replacement));
        state.toggle(replacement);ok(state.size()==255&&!state.has(replacement));
        state.clear();ok(state.selected().isEmpty()&&!state.allSelected(early)&&!state.allSelected(java.util.Collections.emptyList()));
        CheatCatalog.Entry a=new CheatCatalog.Entry("Puntos",0,"02001234 0001","Libretro · EE. UU.");
        CheatCatalog.Entry alias=new CheatCatalog.Entry("Más puntos",a.format,a.codes,a.source);
        CheatCatalog.Entry b=new CheatCatalog.Entry(a.name,a.format,a.codes,"Otro catálogo · EE. UU.");
        CheatCatalog.Entry distinct=new CheatCatalog.Entry(a.name,a.format,"02001234 0002",a.source);
        CheatSelectionSession pick=new CheatSelectionSession(java.util.Arrays.asList(a,alias,b,distinct));
        pick.toggle(b);ok(pick.has(b)&&!pick.has(a)&&!pick.has(alias)&&!pick.has(distinct));
        pick.toggle(alias);ok(pick.has(b)&&pick.has(alias)&&pick.size()==2);
        CheatCatalog.Entry bRefreshed=new CheatCatalog.Entry(b.name,b.format,b.codes,b.source);
        ok(pick.replace(java.util.Arrays.asList(distinct,bRefreshed,a,alias))==0);
        ok(pick.selected().get(0)==bRefreshed&&pick.selected().get(1)==alias&&!pick.has(a));
        pick.rememberViewport(java.util.Arrays.asList(a,b,distinct),1,-12);
        ok(java.util.Arrays.equals(pick.viewport(java.util.Arrays.asList(distinct,a,bRefreshed)),new int[]{2,-12}));
        ok(java.util.Arrays.equals(pick.viewport(java.util.Arrays.asList(a,alias,distinct)),new int[]{0,0}));
        ok(java.util.Arrays.equals(pick.viewport(java.util.Arrays.asList(b,bRefreshed)),new int[]{0,0}));
        ok(java.util.Arrays.equals(pick.viewport(java.util.Collections.emptyList()),new int[]{0,0}));
        System.out.println("PASS catalog viewport follows exact row and provider across reorder, not a stale list index");
        // A later refresh must never silently swap the chosen source or label.
        ok(pick.replace(java.util.Arrays.asList(a,distinct))==2&&pick.size()==0);
        // A second press scopes removal to visible exact identities rather
        // than erasing a selection built under another filter or provider.
        pick.toggle(b);
        List<CheatCatalog.Entry> visible=java.util.Arrays.asList(a,a,distinct);
        pick.toggleVisible(visible);
        ok(pick.size()==3&&pick.allSelected(visible)&&pick.has(b)&&pick.hiddenSelectionCount(visible)==1);
        ok(CheatDiagnostics.pickerSummary(pick.size(),pick.hiddenSelectionCount(visible),visible.size(),0,"",false)
            .startsWith("3 elegidos (1 fuera del filtro)"));
        pick.toggleVisible(visible);
        ok(pick.size()==1&&pick.has(b)&&!pick.has(a)&&!pick.has(distinct)&&pick.hiddenSelectionCount(visible)==1);
        pick.toggleVisible(java.util.Collections.emptyList());
        ok(pick.size()==1&&pick.has(b));
        pick.clear();ok(pick.size()==0); // Whole-draft clear remains available.
        System.out.println("PASS filtered checkbox bulk actions preserve hidden selections and report their count");
        pick.selectAll(java.util.Arrays.asList(a,b,alias,distinct));
        ok(pick.size()==4&&pick.has(a)&&pick.has(b)&&pick.has(alias)&&pick.has(distinct));
        // The library retains the first selected source, deduplicating identical code bytes only on save.
        StoredCheats library=new StoredCheats();
        for(CheatCatalog.Entry e:pick.selected())library.add(e.format,e.name,e.codes,e.source);
        ok(library.entries().size()==2&&library.find(a.format,a.codes).source.equals(a.source));
        ok(library.find(distinct.format,distinct.codes)!=null);
        System.out.println("PASS catalog checkbox and refresh retain exact label/source; saved library still deduplicates exact codes");

    }
}
