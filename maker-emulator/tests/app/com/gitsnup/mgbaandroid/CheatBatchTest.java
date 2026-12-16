package com.gitsnup.mgbaandroid;
import java.util.*;
public final class CheatBatchTest {
    static CheatCatalog.Entry e(String name,int fmt,String code){return new CheatCatalog.Entry(name,fmt,code,"Demostración");}
    static void ok(boolean v){if(!v)throw new AssertionError();}
    public static void main(String[] args){
        CheatCatalog.Entry first=e("Répel instantáneo",0,"3203F000 0000"),
            duplicate=e("Otra descripción",0,first.codes),different=e("Segundo",1,first.codes),
            invalid=e("Código incompatible",0,"3203F001 0000"),
            last=e("Último",0,"3203F002 0000");
        ok(CheatBatch.matches(first,"instantaneo demostra",-1));ok(CheatBatch.matches(first,"répel",0));
        ok(!CheatBatch.matches(first,"répel",1));ok(!CheatBatch.matches(first,"safari",-1));
        CheatCatalog.Entry japanese=new CheatCatalog.Entry("ポケモン ＨＰ",0,first.codes,"日本版");
        ok(CheatBatch.matches(japanese,"ポケモン hp 日本版",0));
        ok(!CheatBatch.matches(first,"ポケモン",-1));
        ok(!CheatBatch.matches(japanese,"ホケモン",-1));
        ok(!CheatBatch.matches(japanese,"ホ",-1));
        ok(CheatBatch.matches(japanese,"ホ\u309a",-1));
        ok(CheatBatch.matches(japanese,"ﾎﾟ",-1));
        ok(!CheatBatch.matchesText("En pausa","戦闘"));
        ok(CheatBatch.matchesText("Покемон","ПОКЕМОН"));
        CheatBatch.Selection s=new CheatBatch.Selection();
        ok(s.set(first,true)&&s.set(duplicate,true)&&s.has(duplicate)&&s.size()==1);
        ok(s.set(different,true)&&s.size()==2); // a code's format is part of its identity
        ok(s.set(duplicate,false)&&!s.has(first)&&s.has(different));
        for(int i=1;i<CheatBatch.LIMIT;i++)ok(s.set(e("Entrada "+i,0,"code"+i),true));
        ok(s.size()==16&&!s.set(first,true)&&s.set(different,true));
        ok(s.set(different,false)&&s.set(first,true)&&s.selected().get(15)==first);
        final List<Integer> calls=new ArrayList<>();
        CheatBatch.Result r=CheatBatch.importSelected(Arrays.asList(first,duplicate,invalid,different,last),
            Arrays.asList(3,8),Collections.emptySet(),(slot,e)->{
                calls.add(slot);
                return e==invalid?-1:0;
            });
        ok(calls.equals(Arrays.asList(3,8,8))&&r.duplicates==1&&r.invalid==1&&r.full==1);
        ok(r.added.size()==2&&r.added.get(0).entry==first&&r.added.get(1).entry==different);
        ok(r.added.get(0).slot==3&&r.added.get(1).slot==8&&!r.interrupted);
        r=CheatBatch.importSelected(Arrays.asList(first,different,last),Arrays.asList(3,8),
            Collections.singleton(CheatBatch.key(first)),(slot,e)->e==different?-2:0);
        ok(r.interrupted&&r.added.isEmpty()&&r.duplicates==1&&r.invalid==0);
        r=CheatBatch.importSelected(Arrays.asList(first,last),Arrays.asList(3,8),
            Collections.emptySet(),(slot,e)->e==last?-2:0);
        ok(r.interrupted&&r.added.size()==1&&r.added.get(0).entry==first);
        CheatCatalog.Entry a=new CheatCatalog.Entry("Mismo efecto",0,"82000000 0001","Fuente Alfa · Edición española"),
            b=new CheatCatalog.Entry("Mismo efecto",0,"82000000 0002","Fuente Beta · Edición española"),
            repeated=new CheatCatalog.Entry("Otro nombre",0,a.codes,"Fuente Beta · Edición española");
        CheatBatch.Selection variants=new CheatBatch.Selection();
        ok(variants.set(a,true)&&variants.set(b,true)&&variants.set(repeated,true)&&variants.size()==2);
        ok(CheatBatch.matches(a,"fuente alfa",0)&&!CheatBatch.matches(b,"fuente alfa",0));
        ok(variants.selected().get(1)==b);
        List<CheatCatalog.Entry> original=Arrays.asList(a,b),
            equalReload=Arrays.asList(new CheatCatalog.Entry(a.name,a.format,a.codes,a.source),
                                      new CheatCatalog.Entry(b.name,b.format,b.codes,b.source));
        ok(CheatBatch.sameCatalogContent("Libretro · ES","admitidos 2",null,1,original,
            "Libretro · ES","admitidos 2",null,1,equalReload));
        for(List<CheatCatalog.Entry> changed:Arrays.asList(Arrays.asList(b,a),Arrays.asList(a,repeated),
                Collections.singletonList(a),Arrays.asList(e(a.name,a.format,a.codes),b)))
            ok(!CheatBatch.sameCatalogContent("Libretro · ES","admitidos 2",null,1,original,
                "Libretro · ES","admitidos 2",null,1,changed));
        ok(!CheatBatch.sameCatalogContent("Libretro · ES","admitidos 2",null,1,original,
            "Libretro · EN","admitidos 2",null,1,equalReload));
        ok(!CheatBatch.sameCatalogContent("Libretro · ES","admitidos 2",null,1,original,
            "Libretro · ES","admitidos 2",null,2,equalReload));
        System.out.println("PASS refresh compares actual rows in order, provider/edition and diagnostics, not the revision");
        System.out.println("PASS filtro de trucos, selección persistente, deduplicación, ranuras, rechazo y parada durante Link");
    }
}
