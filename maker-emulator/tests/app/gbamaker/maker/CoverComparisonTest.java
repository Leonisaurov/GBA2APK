package app.gbamaker.maker;

import java.io.IOException;
import java.util.*;
import static app.gbamaker.maker.CoverProvider.*;

public final class CoverComparisonTest {
    private static void check(boolean value,String note){if(!value)throw new AssertionError(note);}
    private static IOException indexFailure(int status,String remaining,String retry){
        try{CoverGalleryPlan.requireGithubIndexResponse(status,remaining,retry);return null;}
        catch(IOException failure){return failure;}
    }
    private static void githubIndexBackpressure(){
        CoverComparison<String> gallery=new CoverComparison<>();
        CoverComparison.Batch<String> retail=gallery.record(LIBRETRO,"Spain",Arrays.asList("cached","missing"),null);
        retail.keepPreview(0,new byte[]{1});
        CoverComparison.Batch<String> commons=gallery.record(WIKIMEDIA,"Spain",Collections.singletonList("independent"),null);
        check(indexFailure(200,"0",null)==null,"successful index response accepted even on last request");
        check(indexFailure(429,null,null) instanceof CoverGalleryPlan.Throttled,"HTTP 429 throttles without headers");
        check(indexFailure(403,"0",null) instanceof CoverGalleryPlan.Throttled,"quota exhausted");
        check(indexFailure(403,"25","120") instanceof CoverGalleryPlan.Throttled,"secondary quota throttles despite remaining requests");
        check(CoverComparison.Failure.from(indexFailure(403,"25"," "))==CoverComparison.Failure.UNAVAILABLE,
            "ordinary 403 is not a rate limit");
        check(CoverComparison.Failure.from(indexFailure(503,"0","120"))==CoverComparison.Failure.UNAVAILABLE,
            "503 is still a provider failure");
        gallery.failure(LIBRETRO,"Spain",CoverComparison.Failure.from(indexFailure(429,null,null)));
        check(retail.heading().contains("Límite de consultas") && retail.previews[0]!=null &&
            !gallery.canLoadPreviews(retail) && gallery.canLoadPreviews(commons),
            "index throttling keeps cached tiles and stops only its own missing thumbnails");
        System.out.println("PASS Libretro index backpressure is scoped and classified from GitHub status");
    }
    private static void sourceBackpressure(){
        CoverComparison<String> comparison=new CoverComparison<>();
        CoverComparison.Batch<String> prior=comparison.record(LIBRETRO,"Spain",Arrays.asList("cached","missing"),null);
        prior.keepPreview(0,new byte[]{1});
        CoverComparison.Batch<String> commons=comparison.record(WIKIMEDIA,"Spain",Collections.singletonList("independent"),null);
        CoverComparison.Failure limit=CoverComparison.Failure.from(new CoverGalleryPlan.Throttled());
        comparison.failure(LIBRETRO,"Spain",limit);
        check(prior.heading().contains("Límite de consultas")&&prior.heading().contains("anteriores"),"rate limit not mislabeled as offline");
        check(!prior.canFetchPreviews()&&prior.previews[0]!=null&&prior.previews[1]==null&&commons.canFetchPreviews(),
            "do not retry thumbnails for a rate-limited source, keep cached pixels and other sources");
        CoverComparison.Failure timeout=CoverComparison.Failure.from(new java.net.SocketTimeoutException("untrusted request"));
        comparison.failure(LIBRETRO,"Europe",timeout);
        CoverComparison.Batch<String> empty=comparison.groups().get(0);
        check(empty.items.isEmpty()&&empty.heading().contains("tardó demasiado")&&!empty.heading().contains("untrusted"),
            "time limit has a safe distinct explanation, no stale match");
        check(comparison.record(LIBRETRO,"Spain",Collections.singletonList("fresh"),null).canFetchPreviews(),
            "a successful explicit retry resumes thumbnail loading");
        System.out.println("PASS cover rate limits retain previews and defer only their provider");
    }
    private static void thumbnailBackpressure(){
        varScenario();
        System.out.println("PASS cover thumbnail limit is current-provider only; no cached downloads until catalog refresh settles");
    }
    private static void varScenario(){
        CoverComparison<String> gallery=new CoverComparison<>();
        CoverComparison.Batch<String> first=gallery.record(LIBRETRO,"Spain",Arrays.asList("cached","missing"),null);
        first.keepPreview(0,new byte[]{1});
        CoverComparison.Batch<String> other=gallery.record(WIKIMEDIA,"Spain",Collections.singletonList("other"),null);
        check(gallery.thumbnailThrottled(first),"first current image 429");
        check(!gallery.canLoadPreviews(first)&&first.previews[0]!=null&&gallery.canLoadPreviews(other),"retain cached and independent group");
        check(!gallery.thumbnailThrottled(first),"duplicate throttle does not modify state");
        gallery.beginSearch(Collections.singletonMap(LIBRETRO,"Spain"));
        check(!gallery.canLoadPreviews(first)&&first.previews[0]!=null&&!gallery.canLoadPreviews(other),"same-query refresh never fetches old thumbnails while pending");
        CoverComparison.Batch<String> fresh=gallery.record(LIBRETRO,"Spain",Collections.singletonList("fresh"),null);
        check(!gallery.thumbnailThrottled(first)&&gallery.canLoadPreviews(fresh),"late old 429 cannot block new response");
        gallery.beginSearch(Collections.singletonMap(LIBRETRO,"Spain"));
        check(!gallery.canLoadPreviews(fresh),"even a healthy retained batch waits for the new catalog result");
        gallery.failure(LIBRETRO,"Spain",CoverComparison.Failure.TIMEOUT);
        check(gallery.canLoadPreviews(fresh),"after a time limit it is safe to use retained gallery");
    }
    private static void successfulRefreshKeepsUniquePreviews(){
        CoverComparison<String> gallery=new CoverComparison<>();
        CoverComparison.Batch<String> previous=gallery.record(LIBRETRO,"same",Arrays.asList("Spain","Japan","duplicate","duplicate"),null);
        for(int i=0;i<previous.items.size();i++)previous.keepPreview(i,new byte[]{(byte)(i+1)});
        gallery.beginSearch(Collections.singletonMap(LIBRETRO,"same"));
        CoverComparison.Batch<String> next=gallery.record(LIBRETRO,"same",Arrays.asList("Japan","Spain","new","duplicate"),null);
        check(Arrays.equals(next.previews[0],new byte[]{2})&&Arrays.equals(next.previews[1],new byte[]{1}),
            "same identified image may move but keeps its previously loaded pixels");
        check(next.previews[2]==null&&next.previews[3]==null,"new and ambiguous results fetch normally");
        CoverComparison.Batch<String> repeat=gallery.record(LIBRETRO,"same",Arrays.asList("Spain","Spain","Japan"),null);
        check(repeat.previews[0]==null&&repeat.previews[1]==null&&repeat.previews[2]!=null,"do not borrow into duplicates");
        CoverComparison.Batch<String> source=gallery.record(WIKIMEDIA,"same",Collections.singletonList("Japan"),null);
        check(source.previews[0]==null,"cross-provider borrow prohibited");
        gallery.beginSearch(Collections.singletonMap(LIBRETRO,"different"));
        CoverComparison.Batch<String> query=gallery.record(LIBRETRO,"different",Collections.singletonList("Japan"),null);
        check(query.previews[0]==null,"never retain a previous region or query");
        System.out.println("PASS refreshed cover order reuses only unique unchanged provider previews");
    }
    private static void dismissedSearchRestoresRetainedThumbnailEligibility(){
        CoverComparison<String> gallery=new CoverComparison<>();
        CoverComparison.Batch<String> good=gallery.record(LIBRETRO,"Spain",Arrays.asList("cached","missing"),null);
        good.keepPreview(0,new byte[]{21});
        CoverComparison.Batch<String> throttled=gallery.record(WIKIMEDIA,"Spain",Collections.singletonList("with cooldown"),null);
        check(gallery.thumbnailThrottled(throttled),"witness a current throttled source");
        EnumMap<CoverProvider,String> selection=new EnumMap<CoverProvider,String>(CoverProvider.class);
        selection.put(LIBRETRO,"Spain");selection.put(WIKIMEDIA,"Spain");
        CoverComparison.Search dismissed=gallery.beginSearch(selection);
        check(!gallery.canLoadPreviews(good),"old thumbs wait during retry");
        CoverComparison.Search resumed=gallery.beginSearch(selection);
        gallery.cancelSearch(dismissed);
        check(!gallery.canLoadPreviews(good),"old dismiss must not unpause newer query");
        gallery.cancelSearch(resumed);
        check(gallery.canLoadPreviews(good)&&good.previews[0][0]==21&&good.previews[1]==null,"reopen can load missing thumb");
        check(!gallery.canLoadPreviews(throttled),"reopen doesn't clear provider rate limit");
        selection.remove(WIKIMEDIA);selection.put(LIBRETRO,"Europe");
        gallery.cancelSearch(gallery.beginSearch(selection));
        check(gallery.groups().isEmpty(),"no old art from another edition or deselected provider");
        System.out.println("PASS a dismissed exact cover query cannot strand pending thumbnails or unlock a newer search");
    }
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
        comparison.beginSearch(Collections.singletonMap(WIKIMEDIA,"Other"));
        check(comparison.status(0,0,0,1).equals("Buscando portadas…"),"old failures leave the current search");
        comparison.record(WIKIMEDIA,"Other",Collections.singletonList("Other art"),null);
        check(comparison.status(1,0,0,0).equals("1 portada"),"healthy result resets status");
    }
    private static void commonsRegionRetry(){
        CoverSearchPlan es=CoverSearchPlan.of("Pokémon Emerald (Spain)","Pokémon Emerald");
        CoverSearchPlan esRetry=CoverSearchPlan.of("Pokémon Emerald (España)","Pokémon Emerald");
        CoverSearchPlan us=CoverSearchPlan.of("Pokémon Emerald (USA)","Pokémon Emerald");
        check(es.preview().equals(us.preview()),"only the score's region preference changes");
        check(es.score("Pokémon Emerald box front Spain","")>us.score("Pokémon Emerald box front Spain",""),
            "regional preference affects Commons order");
        CoverComparison<String> gallery=new CoverComparison<>();
        CoverComparison.Batch<String> spanish=gallery.record(WIKIMEDIA,es.comparisonKey(),Collections.singletonList("Spain"),null);
        spanish.keepPreview(0,new byte[]{1});
        CoverComparison.Batch<String> retail=gallery.record(LIBRETRO,"Other source",Collections.singletonList("Other"),null);
        EnumMap<CoverProvider,String> requested=new EnumMap<>(CoverProvider.class);
        requested.put(LIBRETRO,"Other source");
        requested.put(WIKIMEDIA,esRetry.comparisonKey());
        gallery.beginSearch(requested);
        check(gallery.groups().contains(spanish),"equivalent regional retry keeps the loaded tile");
        requested.put(WIKIMEDIA,us.comparisonKey());
        gallery.beginSearch(requested);
        check(gallery.groups().equals(Collections.singletonList(retail)),"new Commons region retires old tile immediately");
        gallery.failure(WIKIMEDIA,us.comparisonKey(),"Offline");
        check(gallery.groups().get(1).items.isEmpty(),"failed new Commons region cannot restore old art");
        CoverSearchPlan fr=CoverSearchPlan.of("Synthetic Quest (France)","Synthetic Quest");
        CoverSearchPlan de=CoverSearchPlan.of("Synthetic Quest (Germany)","Synthetic Quest");
        CoverComparison.Batch<String> french=gallery.record(WIKIMEDIA,fr.comparisonKey(),Collections.singletonList("France"),null);
        byte[] png={12};french.keepPreview(0,png);
        requested.put(WIKIMEDIA,de.comparisonKey());
        gallery.beginSearch(requested);
        check(gallery.groups().equals(Collections.singletonList(retail))
            &&!gallery.isCurrentPreview(french,0,french.items.get(0),png),"France cannot remain selectable in Germany search");

    }
    private static void rejectsStaleCoverConfirmation(){
        CoverComparison<String> gallery=new CoverComparison<>();
        String exact=new String("España"), other=new String("Europa");
        byte[] shown={11}, replacement={12};
        CoverComparison.Batch<String> old=gallery.record(LIBRETRO,"Esmeralda",Arrays.asList(exact,other),null);
        old.keepPreview(0,shown);
        check(gallery.isCurrentPreview(old,0,exact,shown),"exact original image can confirm");
        check(!gallery.isCurrentPreview(old,0,new String(exact),shown),"same label is not the same card");
        check(!gallery.isCurrentPreview(old,1,exact,shown),"index mismatch fails closed");
        check(!gallery.isCurrentPreview(old,0,exact,shown.clone()),"another byte array does not own confirmation");
        gallery.record(WIKIMEDIA,"Esmeralda",Collections.singletonList(other),null);
        check(gallery.isCurrentPreview(old,0,exact,shown),"unrelated provider does not invalidate choice");
        CoverComparison.Batch<String> next=gallery.record(LIBRETRO,"Esmeralda",Arrays.asList(other,exact),null);
        check(!gallery.isCurrentPreview(old,0,exact,shown),"old tile cannot confirm after reorder");
        check(gallery.isCurrentPreview(next,1,exact,shown),"current tile may show the retained thumbnail");
        next.keepPreview(1,replacement);
        check(!gallery.isCurrentPreview(next,1,exact,shown),"old preview cannot confirm replacement pixels");
        check(gallery.isCurrentPreview(next,1,exact,replacement),"fresh same-tile preview can confirm");
        gallery.beginSearch(Collections.singletonMap(WIKIMEDIA,"Esmeralda"));
        check(!gallery.isCurrentPreview(next,1,exact,replacement),"deselected provider cannot confirm");
        System.out.println("PASS retired cover tiles and previews cannot supply a later confirmation");
    }
    private static void sourceNotesSurviveEmptyAndPartialRefresh(){
        CoverComparison<String> gallery=new CoverComparison<>();
        CoverComparison.Batch<String> empty=gallery.record(LIBRETRO,"España",Collections.emptyList(),"Catálogo guardado");
        check(empty.heading().equals("Libretro · Sin resultados · Catálogo guardado"),"empty result must show cached provenance");
        CoverComparison.Batch<String> commons=gallery.record(WIKIMEDIA,"España",Collections.emptyList(),"Ninguna imagen incorporable");
        check(commons.heading().contains("Ninguna imagen incorporable")&&!commons.heading().contains("Catálogo guardado"),
            "empty source reasons stay independent");
        CoverComparison.Batch<String> retained=gallery.record(LIBRETRO,"España",Collections.singletonList("Arte"),"Catálogo guardado");
        retained.keepPreview(0,new byte[]{9});
        gallery.failure(LIBRETRO,"España",CoverComparison.Failure.TIMEOUT);
        check(retained.heading().contains("tardó demasiado")&&retained.heading().contains("Catálogo guardado")
            &&retained.previews[0][0]==9,"failed refresh preserves its matching snapshot and provenance");
        gallery.failure(LIBRETRO,"España",CoverComparison.Failure.RATE_LIMITED);
        check(retained.heading().contains("Límite de consultas")
            &&retained.heading().split("Catálogo guardado",-1).length==2&&!retained.heading().contains("tardó demasiado"),
            "repeated failures refresh the reason and do not accumulate provenance");
        check(gallery.groups().contains(commons)&&commons.heading().contains("Ninguna imagen incorporable"),
            "partial refresh never touches another provider");
        gallery.failure(LIBRETRO,"Europa",CoverComparison.Failure.UNAVAILABLE);
        check(!gallery.groups().get(0).heading().contains("Catálogo guardado")&&gallery.groups().get(0).items.isEmpty(),
            "cached provenance belongs only to the exact query that produced it");
    }
    public static void main(String[] args){
        sourceNotesSurviveEmptyAndPartialRefresh();
        rejectsStaleCoverConfirmation();
        dismissedSearchRestoresRetainedThumbnailEligibility();
        commonsRegionRetry();
        sourceFeedback();
        githubIndexBackpressure();
        sourceBackpressure();
        thumbnailBackpressure();
        successfulRefreshKeepsUniquePreviews();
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
        gallery.beginSearch(selected);
        check(gallery.groups().contains(retail)&&retail.previews[0]!=null,"same query keeps visible preview while retrying");
        selected.put(LIBRETRO,"Esmeralda · Europa");
        gallery.beginSearch(selected);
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
        gallery.beginSearch(selected);
        check(gallery.groups().equals(Arrays.asList(longBatch,commons))
            &&commons.previews[0]!=null,"only opted-in providers stay together while exact-query results are retained");
        selected.remove(WIKIMEDIA);
        selected.put(LIBRETRO,"Otro juego · Japón");
        gallery.beginSearch(selected);
        check(gallery.groups().isEmpty(),"new search hides both deselected providers and old selected results");
        gallery.failure(LIBRETRO,"Otro juego · Japón","HTTP 429");
        check(gallery.groups().size()==1&&gallery.groups().get(0).items.isEmpty(),
            "failure cannot expose a deselected source");
        selected.put(WIKIMEDIA,"Pokémon Emerald");
        gallery.beginSearch(selected);
        check(gallery.groups().size()==1,"re-selecting a provider requires a new response");
        System.out.println("PASS opt-in gallery selection, same-query retention, no stale source/region, failure and memory bounds");
    }
}
