package app.gbamaker.maker;

import java.util.*;
import java.text.Normalizer;

/** Reviewed static files from Libretro's upstream GBA gallery. No browsing/scraping or redistribution grant. */
final class RetailCoverCatalog {
    private static final String SOURCE="https://github.com/libretro-thumbnails/Nintendo_-_Game_Boy_Advance/blob/master/";
    private static final String MEDIA="https://raw.githubusercontent.com/libretro-thumbnails/Nintendo_-_Game_Boy_Advance/master/";
    private static final String RETAIL_ATTRIBUTION="Libretro · portada del editor (uso personal elegido)";
    static final class Entry {
        final String code,title,url,page;
        Entry(String code,String title,String category,String path){
            this.code=code;this.title=title;url=MEDIA+category+"/"+path;page=SOURCE+category+"/"+path;
        }
        String credit(){return RETAIL_ATTRIBUTION+"\n"+title+"\n"
            +"Arte de sus titulares; Libretro lo cataloga. No hay una licencia libre verificada para este arte.\n"
            +url+"\n"+page+"\nAdaptación: redimensionada como ícono.\n";}
    }
    private static final String SPAIN="Pokemon%20-%20Edicion%20Esmeralda%20(Spain).png";
    private static final String EN="Pokemon%20-%20Emerald%20Version%20(USA,%20Europe).png";
    private static final String JP="Pocket%20Monsters%20-%20Emerald%20(Japan).png";
    private static final List<Entry> EMERALD=Collections.unmodifiableList(Arrays.asList(
        new Entry("BPES","Carátula · Pokémon Edición Esmeralda (España)","Named_Boxarts",SPAIN),
        new Entry("BPES","Pantalla de título · España","Named_Titles",SPAIN),
        new Entry("BPES","Captura del juego · España","Named_Snaps",SPAIN),
        new Entry("BPEE","Carátula · Pokémon Emerald Version (EE. UU./Europa)","Named_Boxarts",EN),
        new Entry("BPEJ","Carátula · Pocket Monsters Emerald (Japón)","Named_Boxarts",JP)
    ));
    private static final List<Entry> OTHER=Collections.unmodifiableList(Arrays.asList(
        new Entry("BPRS","Carátula · Pokémon Rojo Fuego","Named_Boxarts","Pokemon%20-%20Edicion%20Rojo%20Fuego%20(Spain).png"),
        new Entry("BPGS","Carátula · Pokémon Verde Hoja","Named_Boxarts","Pokemon%20-%20Edicion%20Verde%20Hoja%20(Spain).png"),
        new Entry("AXVS","Carátula · Pokémon Rubí","Named_Boxarts","Pokemon%20-%20Edicion%20Rubi%20(Spain).png"),
        new Entry("AXPS","Carátula · Pokémon Zafiro","Named_Boxarts","Pokemon%20-%20Edicion%20Zafiro%20(Spain).png"),
        new Entry("BPRE","Carátula · Pokémon FireRed","Named_Boxarts","Pokemon%20-%20FireRed%20Version%20(USA,%20Europe).png"),
        new Entry("BPGE","Carátula · Pokémon LeafGreen","Named_Boxarts","Pokemon%20-%20LeafGreen%20Version%20(USA,%20Europe).png"),
        new Entry("AXVE","Carátula · Pokémon Ruby","Named_Boxarts","Pokemon%20-%20Ruby%20Version%20(USA,%20Europe).png"),
        new Entry("AXPE","Carátula · Pokémon Sapphire","Named_Boxarts","Pokemon%20-%20Sapphire%20Version%20(USA,%20Europe).png"),
        new Entry("AWRE","Carátula · Advance Wars","Named_Boxarts","Advance%20Wars%20(USA).png"),
        new Entry("AW2E","Carátula · Advance Wars 2","Named_Boxarts","Advance%20Wars%202%20-%20Black%20Hole%20Rising%20(USA).png"),
        new Entry("BZME","Carátula · The Legend of Zelda: The Minish Cap","Named_Boxarts","Legend%20of%20Zelda,%20The%20-%20The%20Minish%20Cap%20(USA).png"),
        new Entry("AMKE","Carátula · Mario Kart: Super Circuit","Named_Boxarts","Mario%20Kart%20-%20Super%20Circuit%20(USA).png"),
        new Entry("AMTE","Carátula · Metroid Fusion","Named_Boxarts","Metroid%20Fusion%20(USA).png")
    ));
    private RetailCoverCatalog(){}
    static List<Entry> find(String code,String canonicalTitle,boolean patched){
        if(patched)return Collections.emptyList();
        boolean known=code!=null && code.matches("BPE[JEPISDF]");
        boolean title=canonicalTitle!=null && ("Pokémon Emerald".equals(canonicalTitle) ||
                                                  "Pokémon Esmeralda".equals(canonicalTitle));
        for(Entry candidate:OTHER)if(Objects.equals(candidate.code,code)){
            String family=code.substring(0,3);
            List<Entry> choices=new ArrayList<>();
            choices.add(candidate);
            for(Entry e:OTHER)if(e!=candidate&&e.code.startsWith(family))choices.add(e);
            return choices;
        }
        if(!known && !title){
            String key=key(canonicalTitle);
            for(Entry candidate:OTHER)if(key.equals(key(candidate.title.substring("Carátula · ".length()))))
                return Collections.singletonList(candidate);
            return Collections.emptyList();
        }
        List<Entry> result=new ArrayList<>(EMERALD);
        result.sort(Comparator.comparingInt(e->Objects.equals(e.code,code)?0:1));
        return result;
    }
    private static String key(String title){
        return Normalizer.normalize(title==null?"":title,Normalizer.Form.NFKD)
            .toLowerCase(Locale.ROOT).replaceAll("\\p{M}+","")
            .replaceAll("[^\\p{L}\\p{N}]+"," ").trim();
    }
    static boolean allowed(String url){
        for(Entry e:EMERALD)if(e.url.equals(url))return true;
        for(Entry e:OTHER)if(e.url.equals(url))return true;
        return false;
    }
    static boolean retailerAttribution(String value){return value!=null && value.startsWith(RETAIL_ATTRIBUTION+"\n");}
}
