package app.gbamaker.maker;

/** Real imageinfo URL shapes and fail-closed attacks on the parser boundaries. */
public final class CoverCatalogPolicyTest {
    private static final String PATH="/wikipedia/commons/thumb/a/a4/Hoenn_Map.png/500px-Hoenn_Map.png";
    private static final String PARAMS="?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail";
    private static void check(boolean when,String description){if(!when)throw new AssertionError(description);}
    public static void main(String[] args){
        check("https://creativecommons.org/publicdomain/zero/1.0/".equals(
            CoverCatalogPolicy.license("CC0","http://creativecommons.org/publicdomain/zero/1.0/deed.en")),"real Commons CC0");
        check("https://creativecommons.org/licenses/by/4.0/".equals(
            CoverCatalogPolicy.license("CC BY 4.0","https://creativecommons.org/licenses/by/4.0/deed.pt-br")),"localized CC BY");
        check(CoverCatalogPolicy.license("CC BY 4.0","https://creativecommons.org/licenses/by/4.0/")!=null,"canonical CC BY");
        for(String bad:new String[]{
            "https://creativecommons.org/licenses/by/4.0/", "http://creativecommons.org/publicdomain/zero/1.0/../1.0/",
            "https://creativecommons.org/publicdomain/zero/1.0/deed.en?redirect=1", "http://creativecommons.org:80/publicdomain/zero/1.0/",
            "http://creativecommons.org@evil.example/publicdomain/zero/1.0/", "https://creativecommons.org.evil.example/publicdomain/zero/1.0/",
            "http://creativecommons.org/publicdomain/zero/1.0/deed.en#extra", "https://creativecommons.org/publicdomain/zero/1.0/deed%2Een"})
            check(CoverCatalogPolicy.license("CC0",bad)==null,"reject license "+bad);
        check(CoverCatalogPolicy.license("CC BY-SA 4.0","https://creativecommons.org/licenses/by/4.0/")==null,"reject other license label");
        check(CoverCatalogPolicy.thumbnail("https://thumb.wikimedia.org"+PATH+PARAMS),"actual Hoenn Map thumbnail");
        check(CoverCatalogPolicy.thumbnail("https://upload.wikimedia.org"+PATH),"legacy upload thumbnail");
        check(CoverCatalogPolicy.thumbnail("https://upload.wikimedia.org/wikipedia/commons/thumb/a/a4/Caf%C3%A9.jpg/500px-Caf%C3%A9.jpg"),"encoded title");
        for(String bad:new String[]{
            "http://thumb.wikimedia.org"+PATH+PARAMS, "https://thumb.wikimedia.org.evil.example"+PATH, "https://thumb.wikimedia.org@evil.example"+PATH,
            "https://thumb.wikimedia.org:443"+PATH, "https://thumb.wikimedia.org"+PATH+"#fragment", "https://thumb.wikimedia.org"+PATH+"?next=evil",
            "https://thumb.wikimedia.org"+PATH+PARAMS+"&extra=bad", "https://thumb.wikimedia.org"+PATH.replace("/a4/","/b4/"),
            "https://thumb.wikimedia.org"+PATH.replace("/a4/","%2fa4/"), "https://thumb.wikimedia.org"+PATH.replace("500px-Hoenn","500px-Other"),
            "https://thumb.wikimedia.org"+PATH.replace("Hoenn_Map.png","bad%5cpath.png"), "https://thumb.wikimedia.org"+PATH.replace(".png",".svg"),
            "https://thumb.wikimedia.org"+PATH.replace("/thumb/","/"), "https://thumb.wikimedia.org"+PATH.replace("/a4/","/a4/../")})
            check(!CoverCatalogPolicy.thumbnail(bad),"reject CDN "+bad);
        check(CoverCatalogPolicy.LAUNCHBOX.equals("https://gamesdb.launchbox-app.com/")
            && !CoverCatalogPolicy.thumbnail(CoverCatalogPolicy.LAUNCHBOX),"fixed website, not an import API");
        String reference=CoverCatalogPolicy.launchBoxSearch("Pokémon Edición Esmeralda");
        check(reference.startsWith(CoverCatalogPolicy.LAUNCHBOX+"games/results/Pok%C3%A9mon%20Edici%C3%B3n%20Esmeralda?"),
            "use the provider's browser search route");
        check(reference.contains("platform=Nintendo+Game+Boy+Advance")&&!CoverCatalogPolicy.thumbnail(reference),
            "GBA-scoped, not a downloadable thumbnail");
        check(CoverCatalogPolicy.launchBoxSearch("https://evil.invalid/").equals(CoverCatalogPolicy.LAUNCHBOX)
            &&CoverCatalogPolicy.launchBoxSearch("../").equals(CoverCatalogPolicy.LAUNCHBOX),"cannot navigate to arbitrary targets");
        check(CoverCatalogPolicy.launchBoxSearch("A&B?mode=evil").contains("A%26B%3Fmode%3Devil"),
            "special characters stay in the search term");
        System.out.println("PASS Commons real metadata/CDN fixtures and strict host, path, scheme and license policy");
    }
}
