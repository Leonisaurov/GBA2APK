package app.gbamaker.maker;

public final class LaunchBoxArtPolicyTest {
    private static final String GAME="https://gamesdb.launchbox-app.com/games/images/2243-pokmon-emerald-version";
    private static final String SPAIN="https://images.launchbox-app.com/cfc2454e-b2f0-484b-b537-ecf0b25affab.jpg";
    private static void check(boolean value,String label){if(!value)throw new AssertionError(label);}
    public static void main(String[] args){
        check(LaunchBoxArtPolicy.page("https://gamesdb.launchbox-app.com/platforms/games/29-nintendo-game-boy-advance"),
            "default public GBA browse page; no title submitted");
        check(LaunchBoxArtPolicy.page(GAME),"official game's visible public gallery");
        String titleSearch=LaunchBoxArtPolicy.searchUrl(" Pokémon Edición Esmeralda ");
        check(("https://gamesdb.launchbox-app.com/games/results/Pok%C3%A9mon%20Edici%C3%B3n%20Esmeralda"
            +"?platform=Nintendo+Game+Boy+Advance&searchText=Pok%C3%A9mon+Edici%C3%B3n+Esmeralda"
            +"+platform%3ANintendo+Game+Boy+Advance").equals(titleSearch),
            "public results for the exact, user-confirmed GBA query");
        check(LaunchBoxArtPolicy.page(titleSearch),"initial results can be navigated and used as an image referrer");
        check(LaunchBoxArtPolicy.searchUrl("Mega Man & Bass #1?").contains("Mega%20Man%20%26%20Bass%20%231%3F"),
            "title punctuation cannot inject a new query or fragment");
        for(String invalid:new String[]{null,"","x","..","../game","https://example.invalid/game",
            "C:"+((char)92)+"game","name\nline","left\u202eright",new String(new char[121]).replace((char)0,'a')})
            check(LaunchBoxArtPolicy.searchUrl(invalid)==null,"invalid search must not open the generic catalogue");

        check(LaunchBoxArtPolicy.selectedImage(SPAIN,GAME,true),"explicit Spanish front selection");
        check(!LaunchBoxArtPolicy.selectedImage(SPAIN,GAME,false),"no preview without user action");
        check(!LaunchBoxArtPolicy.selectedImage(SPAIN,"https://gamesdb.launchbox-app.com/account",true),"source must be public");
        check(!LaunchBoxArtPolicy.page("https://gamesdb.launchbox-app.com/Metadata.zip"),"no data export in WebView");
        check(!LaunchBoxArtPolicy.resource("https://gamesdb.launchbox-app.com/Metadata.zip"),"even as subresource no data export");
        check(!LaunchBoxArtPolicy.resource("https://tracker.example/pixel"),"offsite subresources blocked");
        String css=LaunchBoxArtPolicy.CSS_URL;
        check(!LaunchBoxArtPolicy.resource(css)&&LaunchBoxArtPolicy.responsiveCss(css,false,"GET"),
            "only the exact Bootstrap stylesheet can be served offline; CDN itself remains blocked");
        check(!LaunchBoxArtPolicy.responsiveCss(css,true,"GET")
            &&!LaunchBoxArtPolicy.responsiveCss(css,false,"POST")
            &&!LaunchBoxArtPolicy.responsiveCss(css+"?override",false,"GET")
            &&!LaunchBoxArtPolicy.responsiveCss(css.replace("5.3.9","5.3.8"),false,"GET"),
            "main-frame, changed URL, version or method cannot access the offline stylesheet");
        for(String value:new String[]{SPAIN.replace("https:","http:"),SPAIN.replace(".jpg",".svg"),SPAIN.replace(".jpg",".gif"),
                SPAIN+"?redirect=bad",SPAIN+"#anchor",SPAIN.replace("images.launchbox-app.com","images.launchbox-app.com.evil"),
                SPAIN.replace("images.launchbox-app.com","images.launchbox-app.com@attacker.example"),
                SPAIN.replace("images.launchbox-app.com","images.launchbox-app.com:443"),
                SPAIN.replace("com/cfc","com/%2e%2e/cfc"),SPAIN.replace("com/cfc","com/%2f/cfc"),
                GAME,"file:///sdcard/icon.png","data:image/png;base64,AA=="})
            check(!LaunchBoxArtPolicy.directImage(value),"reject unsupported format, embedded direction or host: "+value);
        check("image/jpeg".equals(LaunchBoxArtPolicy.mimeFor(SPAIN)),"match JPEG header to allowed suffix");
        check(LaunchBoxArtPolicy.matchesSignature("image/jpeg",new byte[]{-1,-40,-1,-32}),"JPEG magic");
        check(!LaunchBoxArtPolicy.matchesSignature("image/jpeg","<html>".getBytes(java.nio.charset.StandardCharsets.UTF_8)),"reject disguised HTML");
        check(LaunchBoxArtPolicy.matchesSignature("image/png",new byte[]{-119,80,78,71,13,10,26,10}),"PNG magic");
        String attribution=LaunchBoxArtPolicy.credit(GAME+"?search=secret",SPAIN);
        check(LaunchBoxArtPolicy.attribution(attribution)&&attribution.contains(SPAIN)&&attribution.contains(GAME)
            &&!attribution.contains("secret"),"public image provenance, not private search terms");
        check(!LaunchBoxArtPolicy.credit("https://gamesdb.launchbox-app.com/games/results/pasted-private-search",SPAIN)
            .contains("pasted-private-search"),"shareable icon credits redact manual query");
        System.out.println("PASS manual LaunchBox gesture, real Spanish media URL, HTTPS/MIME/source boundaries and attribution privacy");
    }
}
