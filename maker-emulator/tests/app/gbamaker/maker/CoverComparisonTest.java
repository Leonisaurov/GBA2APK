package app.gbamaker.maker;

import java.util.*;
import static app.gbamaker.maker.CoverProvider.*;

public final class CoverComparisonTest {
    private static void check(boolean value,String note){if(!value)throw new AssertionError(note);}
    private static void sourceFeedback(){
        CoverComparison<String> comparison=new CoverComparison<>();
        check(comparison.status(0,0,0,0).isEmpty(),"before any consultation");
        check(comparison.status(0,0,0,1).equals("Buscando portadas…"),"still searching");
        comparison.record(LIBRETRO,"Europe",Collections.emptyList(),null);
        check(comparison.status(0,0,0,0).equals("Sin portadas en línea"),"healthy source returned zero");
        comparison.failure(LIBRETRO,"Europe","No se pudo consultar");
        check(comparison.status(0,0,0,0).equals("No se pudo consultar ninguna fuente"),"sole source did not answer");
        check(!comparison.groups().get(0).note.contains("anteriores"),"never claims an empty old search was retained");
        comparison.record(WIKIMEDIA,"One",Collections.emptyList(),null);
        check(comparison.status(0,0,0,0).equals("Sin coincidencias · 1 fuente no disponible"),
            "one empty response is not proof of universal absence");
        CoverComparison.Batch<String> result=comparison.record(WIKIMEDIA,"One",Collections.singletonList("Artwork"),null);
        check(comparison.status(0,1,0,0).equals("Cargando miniaturas…"),"other source can still load");
        check(comparison.status(0,0,1,0).equals("No se pudieron cargar las miniaturas · 1 fuente no disponible"),
            "thumbnail error is distinct from catalog error");
        result.keepPreview(0,new byte[]{1,2,3});
        check(comparison.status(1,0,0,0).equals("1 portada · 1 fuente no disponible")
            &&comparison.groups().contains(result)&&result.previews[0]!=null,"partial failure keeps other source selectable");
        comparison.failure(WIKIMEDIA,"One","No se pudo consultar");
        check(comparison.status(1,0,0,0).equals("1 portada · 2 fuentes no disponibles")
            &&result.previews[0]!=null,"both fail but a prior exact-query preview is still usable");
        comparison.beginSearch(Collections.singletonMap(WIKIMEDIA,"Other"),true);
        check(comparison.status(0,0,0,1).equals("Buscando portadas…"),"old failures leave the current search");
        comparison.record(WIKIMEDIA,"Other",Collections.singletonList("Other art"),null);
        check(comparison.status(1,0,0,0).equals("1 portada"),"healthy result resets status");
    }
    private static void canceledExplicitSearch(){
        CoverComparison<String> fresh=new CoverComparison<>();
        check(fresh.shouldAutoloadDefault(),"new draft allows automatic default");
        fresh.beginSearch(Collections.singletonMap(LIBRETRO,"Default · Cualquier región"),false);
        check(fresh.shouldAutoloadDefault(),"interrupted automatic lookup can retry");
        fresh.beginSearch(Collections.emptyMap(),true);
        check(fresh.shouldAutoloadDefault(),"empty unsubmitted filters don't disable the default");
        fresh.record(LIBRETRO,"Default · Cualquier región",Collections.singletonList("Old art"),null)
            .keepPreview(0,new byte[]{1,2});
        fresh.beginSearch(Collections.singletonMap(WIKIMEDIA,"Exact user title"),true);
        check(fresh.groups().isEmpty(),"custom source immediately detaches previous default art");
        check(fresh.status(0,0,0,1).equals("Buscando portadas…"),"while the visible lookup is pending");
        // The gallery cancels its workers on dismissal: no callback writes a row.
        check(!fresh.hasConsulted()&&!fresh.shouldAutoloadDefault(),
            "restored empty draft must not contact a deselected default source");
        check(fresh.status(0,0,0,0).contains("Filtros guardados"),"the user can retry from the retained filters");
        fresh.beginSearch(Collections.singletonMap(WIKIMEDIA,"Exact user title"),true);
        CoverComparison.Batch<String> result=fresh.record(WIKIMEDIA,"Exact user title",
            Collections.singletonList("Exact art"),null);
        result.keepPreview(0,new byte[]{3,4});
        check(!fresh.shouldAutoloadDefault()&&fresh.groups().equals(Collections.singletonList(result)),
            "only explicit exact-source results can appear after retry");
        check(new CoverComparison<>().shouldAutoloadDefault(),"intent does not leak to another draft");
    }
    public static void main(String[] args){
        sourceFeedback();
        canceledExplicitSearch();
        CoverComparison<String> gallery=new CoverComparison<>();
        check(!gallery.hasConsulted()&&gallery.groups().isEmpty(),"unconsented source not shown or fetched");
        List<String> offered=new ArrayList<>(Arrays.asList("Esmeralda Spain front","Esmeralda Spain title","Esmeralda Spain snap"));
        CoverComparison.Batch<String> retail=gallery.record(LIBRETRO,"Pokémon Esmeralda · España",offered,null);
        retail.keepPreview(0,new byte[]{1,2,3});
        check(gallery.groups().size()==1,"only provider explicitly queried");
        offered.clear();
        CoverComparison.Batch<String> commons=gallery.record(WIKIMEDIA,"Pokémon Emerald",
            Arrays.asList("Hoenn map CC0","Original jewel CC BY"),null);
        commons.keepPreview(0,new byte[]{5,6});
        check(gallery.groups().equals(Arrays.asList(retail,commons)),"second provider adds, never replaces");
        check(retail.items.size()==3&&Arrays.equals(retail.previews[0],new byte[]{1,2,3}),"retail edition and loaded pixels retained");
        check(commons.items.size()==2&&Arrays.equals(commons.previews[0],new byte[]{5,6}),"independent Commons pixels");
        CoverComparison.Batch<String> themed=gallery.record(OPENVERSE,"green gemstone",Collections.singletonList("A photo"),null);
        check(gallery.groups().equals(Arrays.asList(retail,commons,themed)),"third provider preserves both existing sources");
        check(OPENVERSE.id.equals("openverse")&&OPENVERSE.consent.contains("WordPress")&&themed.state==CoverComparison.State.READY,
            "registered ID, disclosure and independent status");
        gallery.failure(LIBRETRO,"Pokémon Esmeralda · España","HTTP 429");
        check(gallery.groups().get(0)==retail&&retail.note.contains("anteriores")&&retail.previews[0]!=null,
            "source failure leaves its existing cards available");
        check(retail.state==CoverComparison.State.FAILED&&commons.note==null,"failure does not touch other provider");
        Map<CoverProvider,String> selected=new EnumMap<>(CoverProvider.class);
        selected.put(LIBRETRO,"Pokémon Esmeralda · España");
        selected.put(WIKIMEDIA,"Pokémon Emerald");
        selected.put(OPENVERSE,"green gemstone");
        gallery.beginSearch(selected,true);
        check(gallery.groups().contains(retail)&&retail.previews[0]!=null,"same query keeps visible preview while retrying");
        selected.put(LIBRETRO,"Esmeralda · Europa");
        gallery.beginSearch(selected,true);
        check(gallery.groups().equals(Arrays.asList(commons,themed)),"hide old edition while fetching new query");
        gallery.failure(LIBRETRO,"Esmeralda · Europa","HTTP 429");
        CoverComparison.Batch<String> failed=gallery.groups().get(0);
        check(failed.state==CoverComparison.State.FAILED&&failed.items.isEmpty()
            &&failed.query.equals("Esmeralda · Europa"),"no wrong-region cards offered if the new query fails");
        CoverComparison.Batch<String> refreshed=gallery.record(LIBRETRO,"Esmeralda · Europa",Collections.singletonList("New Europe"),null);
        check(gallery.groups().equals(Arrays.asList(refreshed,commons,themed)),"refresh only selected provider");
        gallery.failure(OPENVERSE,"different theme","HTTP 429");
        check(gallery.groups().get(2).items.isEmpty()&&refreshed.state==CoverComparison.State.READY,
            "a failed new theme cannot leak old thumbnails or affect another provider");
        check(refreshed.previews[0]==null&&commons.previews[0]!=null,"no stale pixels imposed on new edition");
        refreshed.keepPreview(0,new byte[TemplateApk.MAX_ICON_BYTES+1]);
        check(refreshed.previews[0]==null,"bounded image memory");
        CoverComparison.Batch<String> longBatch=gallery.record(LIBRETRO,"test",Collections.nCopies(22,"x"),null);
        check(longBatch.items.size()==CoverSearchPlan.MAX_RESULTS,"bounded per-provider result limit");
        selected.put(LIBRETRO,"test");
        selected.remove(OPENVERSE);
        gallery.beginSearch(selected,true);
        check(gallery.groups().equals(Arrays.asList(longBatch,commons))
            &&commons.previews[0]!=null,"only opted-in providers stay together while exact-query results are retained");
        selected.remove(WIKIMEDIA);
        selected.put(LIBRETRO,"Otro juego · Japón");
        gallery.beginSearch(selected,true);
        check(gallery.groups().isEmpty(),"new search hides both deselected providers and old selected results");
        gallery.failure(LIBRETRO,"Otro juego · Japón","HTTP 429");
        check(gallery.groups().size()==1&&gallery.groups().get(0).items.isEmpty(),
            "failure cannot expose a deselected source");
        selected.put(WIKIMEDIA,"Pokémon Emerald");
        gallery.beginSearch(selected,true);
        check(gallery.groups().size()==1,"re-selecting a provider requires a new response");
        System.out.println("PASS opt-in gallery selection, same-query retention, no stale source/region, restored canceled source search, failure and memory bounds");
    }
}
