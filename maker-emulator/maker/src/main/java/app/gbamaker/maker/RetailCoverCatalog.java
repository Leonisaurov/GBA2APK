package app.gbamaker.maker;

import java.util.*;

/** Reviewed static files from Libretro's upstream GBA gallery. No browsing/scraping or redistribution grant. */
final class RetailCoverCatalog {
    private static final String SOURCE="https://github.com/libretro-thumbnails/Nintendo_-_Game_Boy_Advance/blob/master/";
    private static final String MEDIA="https://raw.githubusercontent.com/libretro-thumbnails/Nintendo_-_Game_Boy_Advance/master/";
    private static final String RETAIL_ATTRIBUTION="Libretro · portada del editor (derecho de uso confirmado)";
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
    private RetailCoverCatalog(){}
    static List<Entry> find(String code,String canonicalTitle,boolean patched){
        if(patched)return Collections.emptyList();
        boolean known=code!=null && code.matches("BPE[JEPISDF]");
        boolean title=canonicalTitle!=null && ("Pokémon Emerald".equals(canonicalTitle) ||
                                                  "Pokémon Esmeralda".equals(canonicalTitle));
        if(!known && !title)return Collections.emptyList();
        List<Entry> result=new ArrayList<>(EMERALD);
        result.sort(Comparator.comparingInt(e->Objects.equals(e.code,code)?0:1));
        return result;
    }
    static boolean allowed(String url){for(Entry e:EMERALD)if(e.url.equals(url))return true;return false;}
    static boolean retailerAttribution(String value){return value!=null && value.startsWith(RETAIL_ATTRIBUTION+"\n");}
}
