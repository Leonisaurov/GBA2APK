package app.gbamaker.maker;

import java.util.*;
import static app.gbamaker.maker.CoverProvider.*;

public final class CoverComparisonTest {
    private static void check(boolean value,String note){if(!value)throw new AssertionError(note);}
    public static void main(String[] args){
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
        gallery.failure(LIBRETRO,"test","HTTP 429");
        check(gallery.groups().get(0)==retail&&retail.note.contains("anteriores")&&retail.previews[0]!=null,
            "source failure leaves its existing cards available");
        check(retail.state==CoverComparison.State.FAILED&&commons.note==null,"failure does not touch other provider");
        CoverComparison.Batch<String> refreshed=gallery.record(LIBRETRO,"Esmeralda · Europa",Collections.singletonList("New Europe"),null);
        check(gallery.groups().equals(Arrays.asList(refreshed,commons,themed)),"refresh only selected provider");
        check(refreshed.previews[0]==null&&commons.previews[0]!=null,"no stale pixels imposed on new edition");
        refreshed.keepPreview(0,new byte[TemplateApk.MAX_ICON_BYTES+1]);
        check(refreshed.previews[0]==null,"bounded image memory");
        CoverComparison.Batch<String> longBatch=gallery.record(LIBRETRO,"test",Collections.nCopies(22,"x"),null);
        check(longBatch.items.size()==CoverSearchPlan.MAX_RESULTS,"bounded per-provider result limit");
        System.out.println("PASS separate consent, source/edition preservation, no prior-thumbnail reload, refresh/failure and memory bounds");
    }
}
