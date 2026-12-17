package app.gbamaker.maker;

public final class CoverSearchPlanTest {
    private static void check(boolean value,String what){if(!value)throw new AssertionError(what);}
    public static void main(String[] args){
        CoverSearchPlan kana=CoverSearchPlan.of("ホ\u309aケモン","ポケモン");
        check(kana.preview().equals("ポケモン"),"compose decomposed kana in approved query");
        check(kana.score("ポケモン box front","")>=0&&kana.score("ホケモン box front","")==-1,
            "Wikimedia matching must preserve Japanese voicing");

        CoverSearchPlan emerald=CoverSearchPlan.of("Pokémon Esmeralda (Spain) (Rev 1).gba","Pokémon Emerald");
        check(emerald.count()==2,"two requests only");
        check(emerald.preview().equals("Pokémon Esmeralda · Pokémon Emerald"),"explicit aliases before consent");
        check(!emerald.query(0).contains("Spain")&&!emerald.query(0).contains("Rev"),"never send technical/region suffixes");
        check(emerald.query(1).equals("\"Pokémon Emerald\""),"looser fallback alias");
        check(CoverSearchPlan.normalizeTitle("Advance Wars (USA, Europe) [Rev 2].gba").equals("Advance Wars"),"multi-region and bracket revision");
        check(CoverSearchPlan.normalizeTitle("Metroid - Fusion v1.03").equals("Metroid - Fusion"),"unbracketed numeric version");
        check(CoverSearchPlan.normalizeTitle("Esmeralda (Redux)").equals("Esmeralda Redux"),"don't strip meaningful modifiers");
        check(CoverSearchPlan.normalizeTitle("Final Fantasy V Advance").equals("Final Fantasy V Advance"),"roman numeral in title retained");
        int spanish=emerald.score("Pokémon Esmeralda - Box Front (Spain).jpg","");
        int english=emerald.score("Pokemon Emerald Front Cover (USA).png","");
        int back=emerald.score("Pokémon Esmeralda - Contraportada (Spain).jpg","");
        int map=emerald.score("Hoenn Map.png","An open map for Pokémon Emerald");
        check(spanish>english && english>back && back>map && map>=0,"requested regional front above other front, back and related artwork");
        check(emerald.score("Pokémon Ruby Front.png","")<0,"no match merely due to same franchise");
        try{CoverSearchPlan.of("/private/secret/Emerald.gba","Emerald");throw new AssertionError("accepted path");}
        catch(IllegalArgumentException expected){}
        try{CoverSearchPlan.of("https://example.invalid/Emerald","Emerald");throw new AssertionError("accepted URL");}
        catch(IllegalArgumentException expected){}
        try{CoverSearchPlan.of("0123456789abcdef0123456789abcdef","Emerald");throw new AssertionError("accepted hash");}
        catch(IllegalArgumentException expected){}
        String[] locales={"France","Germany","Italy","Australia","Canada"};
        for(String locale:locales){
            CoverSearchPlan selected=CoverSearchPlan.of("Synthetic Quest ("+locale+") (Rev 1).gba","Synthetic Quest");
            check(selected.preview().equals("Synthetic Quest"),"local preference must not go on the network: "+locale);
            check(selected.score("Synthetic Quest box front "+locale+".png","")>
                selected.score("Synthetic Quest box front Japan.png",""),"regional preference missing for "+locale);
        }
        CoverSearchPlan france=CoverSearchPlan.of("Synthetic Quest (France)","Synthetic Quest");
        CoverSearchPlan germany=CoverSearchPlan.of("Synthetic Quest (Germany)","Synthetic Quest");
        check(!france.comparisonKey().equals(germany.comparisonKey()),"different regions must not share a preview key");
        check(CoverSearchPlan.of("Synthetic Quest (Francia)","Synthetic Quest").comparisonKey().equals(france.comparisonKey()),
            "localized equivalent region can reuse previews");
        check(CoverSearchPlan.of("France Quest","France Quest").score("France Quest box front Japan","")==
            CoverSearchPlan.of("France Quest","France Quest").score("France Quest box front Canada",""),
            "a region word inside a title alone is not a new region preference");
        String[][] shortTags={{"ES","Spain"},{"JA","Japan"},{"EU","Europe"}};
        for(String[] entry:shortTags){
            CoverSearchPlan tagged=CoverSearchPlan.of("Synthetic Quest ["+entry[0]+"] (Rev 2).gba","Synthetic Quest");
            CoverSearchPlan full=CoverSearchPlan.of("Synthetic Quest ("+entry[1]+")","Synthetic Quest");
            check(tagged.comparisonKey().equals(full.comparisonKey()),"equivalent explicit tag: "+entry[0]);
            check(tagged.query(1).equals("\"Synthetic Quest\""),"strip edition tag from request");
            check(tagged.score("Synthetic Quest box front "+entry[1],"")>
                tagged.score("Synthetic Quest box front Canada",""),"prefer explicit edition: "+entry[0]);
        }
        check(CoverSearchPlan.of("Japan Quest [ES]","Japan Quest").score("Japan Quest box front (Spain)","")>
            CoverSearchPlan.of("Japan Quest [ES]","Japan Quest").score("Japan Quest box front",""),
            "an explicit edition must override geographic words in the title");
        CoverSearchPlan japanUsa=CoverSearchPlan.of("Japan Quest (USA) (Rev 2).gba","Japan Quest");
        check(japanUsa.comparisonKey().endsWith("\nus"),"explicit region takes precedence over geographic title");
        check(japanUsa.score("Japan Quest box front (USA)","")>japanUsa.score("Japan Quest box front (Japan)",""),
            "prefer explicitly requested USA cover");
        check(CoverSearchPlan.of("Spain Quest (Japan)","Spain Quest").comparisonKey().endsWith("\njp"),
            "explicit Japan must beat Spain in title");
        CoverSearchPlan authored=CoverSearchPlan.of("Apotris","Apotris");
        check(authored.preview().equals("Apotris"),"unmapped general title still searchable twice");
        System.out.println("PASS Commons two-query plan, localized candidate scoring, suffixes, no paths/hash");
    }
}
