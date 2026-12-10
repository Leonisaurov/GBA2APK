package app.gbamaker.maker;

public final class CoverSearchPlanTest {
    private static void check(boolean value,String what){if(!value)throw new AssertionError(what);}
    public static void main(String[] args){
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
        CoverSearchPlan authored=CoverSearchPlan.of("Apotris","Apotris");
        check(authored.preview().equals("Apotris"),"unmapped general title still searchable twice");
        System.out.println("PASS Commons two-query plan, localized candidate scoring, suffixes, no paths/hash");
    }
}
