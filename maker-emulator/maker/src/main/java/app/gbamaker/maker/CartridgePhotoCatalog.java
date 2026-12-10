package app.gbamaker.maker;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;

/** Manually reviewed, licensed PCB photography only; not scraped search or retail packaging. */
final class CartridgePhotoCatalog {
    static final String HOST="https://gbhwdb.gekkio.fi";
    static final String LICENSE="https://creativecommons.org/licenses/by-sa/4.0/";
    static final String AUTHOR="FexCollects";
    static final String PAGE=HOST+"/cartridges/AGB-BPES-0/fexcollects-1.html";
    private static final String MEDIA=HOST+"/static/AGB-BPES-0/fexcollects-1";
    static final String FRONT=MEDIA+"_02_pcb_front.jpg";
    static final String BACK=MEDIA+"_03_pcb_back.jpg";

    private CartridgePhotoCatalog(){}
    static List<String> sources(String code,int revision,boolean patched){
        return !patched && "BPES".equals(code) && revision==0
            ?Arrays.asList(FRONT,BACK):Collections.emptyList();
    }
    static boolean allowed(String uri){return FRONT.equals(uri) || BACK.equals(uri);}
}
