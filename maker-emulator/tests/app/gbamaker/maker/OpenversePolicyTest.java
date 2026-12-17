package app.gbamaker.maker;

public final class OpenversePolicyTest {
    private static final String TITLE="A decorative brass tray filled with polished, multi-colored crystal and gemstone spheres, featuring hues of blue, pink, white, black, and green.";
    private static final String LAND="https://wordpress.org/photos/photo/1146a1b0c8/";
    private static final String CDN="https://pd.w.org/2026/05/1146a1b0c8a6cd397.51174772-1865x2048.jpeg";
    private static void check(boolean value,String note){if(!value)throw new AssertionError(note);}
    private static OpenversePolicy.Artwork photo(String q,String source,String license,String version,String landing,String asset){
        return OpenversePolicy.accept(q,TITLE,"Manjil Aryal",source,source,license,version,OpenversePolicy.CC0,landing,asset);
    }
    private static OpenversePolicy.Artwork themed(String query,String title){
        return OpenversePolicy.accept(query,title,"Synthetic title fixture","wordpress","wordpress",
            "cc0","1.0",OpenversePolicy.CC0,LAND,CDN);
    }

    public static void main(String[] args){
        check(OpenversePolicy.accept("ホ\u309aケモン","ポケモン photo","Fixture","wordpress","wordpress",
            "cc0","1.0",OpenversePolicy.CC0,LAND,CDN)!=null,"canonical kana matches the approved query");
        check(OpenversePolicy.accept("ポケモン","ホケモン photo","Fixture","wordpress","wordpress",
            "cc0","1.0",OpenversePolicy.CC0,LAND,CDN)==null,"community title must preserve Japanese voicing");

        check(themed("赤 figurine","青 figurine")==null,"must not discard a one-character color term");
        check(themed("赤 figurine","赤 figurine")!=null,"the exact one-character color is useful");
        check(themed("赤 龍","赤 龍 ceramic photo")!=null,"an approved two-token CJK theme must match");
        check(themed("F-Zero","X-Zero sculpture")==null,"must not discard a one-character Latin title term");
        check(themed("Ｆ－Ｚｅｒｏ","F-Zero sculpture")!=null,"still folds character width for matching");
        check(themed("!!!","Green object")==null,"only punctuation is not a usable motif");
        check(themed("\u0301\u0302","\u0301\u0302")==null,"detached combining marks are not a usable motif");
        OpenversePolicy.Artwork data=photo("green gemstone","wordpress","cc0","1.0",LAND,CDN);
        check(data!=null&&data.shortLicense().equals("CC0 1.0"),"live useful themed fixture");
        check(data.attribution().contains("Manjil Aryal")&&data.attribution().contains("Openverse")&&data.attribution().contains(LAND),"origin and rights retained");
        check(photo("Pokémon Emerald","wordpress","cc0","1.0",LAND,CDN)==null,"don't label themed photo a game cover");
        check(photo("green gemstone","flickr","cc0","1.0",LAND,CDN)==null,"unverified index collections not enabled");
        check(photo("green gemstone","wordpress","by","4.0",LAND,CDN)==null,"deny non-CC0 photo");
        check(photo("green gemstone","wordpress","cc0","2.0",LAND,CDN)==null,"check version");
        for(String denied:new String[]{CDN.replace("https://","http://"),CDN.replace("pd.w.org","pd.w.org.example"),
                CDN+"?redirect=bad",CDN.replace("1146a1b0c8","fffffffffe"),CDN.replace("05","13"),CDN.replace(".jpeg",".svg")})
            check(photo("green gemstone","wordpress","cc0","1.0",LAND,denied)==null,"explicit HTTPS host, identity, format policy");
        check(OpenversePolicy.query("/private/gba/foo.gba")==null&&OpenversePolicy.query("foo.gba")==null&&
            OpenversePolicy.query("0123456789abcdef0123456789abcdef")==null&&OpenversePolicy.query("https://bad.example")==null,"no paths or file hashes");
        System.out.println("PASS exact Openverse WordPress CC0 photo fixture, consent input and strict source identity");
    }
}
