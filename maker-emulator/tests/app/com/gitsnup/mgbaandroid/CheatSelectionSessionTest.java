package com.gitsnup.mgbaandroid;

import java.util.ArrayList;
import java.util.List;

public final class CheatSelectionSessionTest {
    private static void ok(boolean condition){if(!condition)throw new AssertionError();}
    private static CheatCatalog.Entry row(int n){
        return new CheatCatalog.Entry((n%2==0?"Puntos ":"Vidas ")+n,0,String.format("%08X 0001",0x02000000+n));
    }
    public static void main(String[] args){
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
        CheatCatalog.Entry first=changed.get(0),replacement=new CheatCatalog.Entry("Nueva descripción",first.format,first.codes,"Version 2");
        changed.set(0,replacement);
        ok(state.replace(changed)==1&&state.size()==256&&state.has(replacement)&&!state.has(all.get(0)));
        ok(state.selected().contains(replacement)&&!state.selected().contains(first));
        ok(state.query.equals("Puntos")&&state.format==1&&state.filtersOpen&&state.firstVisible==30&&state.scrollTop==-9);
        state.toggle(replacement);ok(state.size()==255&&!state.has(replacement));
        state.toggle(replacement);ok(state.size()==256&&state.has(replacement));
        state.clear();ok(state.selected().isEmpty()&&!state.allSelected(early)&&!state.allSelected(java.util.Collections.emptyList()));
        System.out.println("PASS 257 selections, filtered select-all, global clear, retained draft and safe refresh reconciliation");
    }
}
