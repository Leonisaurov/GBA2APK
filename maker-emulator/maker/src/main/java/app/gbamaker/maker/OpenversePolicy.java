package app.gbamaker.maker;

import java.net.URI;
import java.net.URISyntaxException;
import java.text.Normalizer;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Fail-closed Openverse metadata and CDN policy for optional community art. */
final class OpenversePolicy {
    static final int LIMIT=8;
    static final String CC0="https://creativecommons.org/publicdomain/zero/1.0/";
    private static final Pattern WPOST=Pattern.compile("/photos/photo/([a-f0-9]{10})/?");
    private static final Pattern WIMAGE=Pattern.compile("/[0-9]{4}/(?:0[1-9]|1[0-2])/([a-f0-9]{10})[a-f0-9]{0,32}(?:[.][0-9]{1,15})?(?:-[0-9]{1,5}x[0-9]{1,5}|-scaled)?[.]jpe?g");
    private OpenversePolicy(){}

    static String query(String raw){
        if(raw==null)return null;
        String clean=Normalizer.normalize(raw,Normalizer.Form.NFKC).trim();
        return clean.codePointCount(0,clean.length())<=90 && clean.length()>=2 && plain(clean,180)
            &&clean.codePoints().anyMatch(Character::isLetterOrDigit)
            &&clean.indexOf('/')<0&&clean.indexOf('\\')<0&&!clean.matches("(?i)[a-f0-9]{16,90}")
            &&!clean.toLowerCase(Locale.ROOT).endsWith(".gba")?clean:null;
    }

    static final class Artwork {
        final String title,author,source,landing,license,asset;
        private Artwork(String title,String author,String source,URI landing,String license,URI asset){
            this.title=title;this.author=author;this.source=source;this.landing=landing.toString();
            this.license=license;this.asset=asset.toString();
        }
        String shortLicense(){return "CC0 1.0";}
        String attribution(){
            return title+" — "+author+"\n"+source+" · "+landing+"\n"
                +shortLicense()+" · "+license+"\nAdaptada como ícono. Imagen comunitaria; no es una carátula oficial.";
        }
    }

    static Artwork accept(String query,String title,String author,String source,String provider,
                          String license,String version,String licenseUrl,String landing,String asset){
        if(!plain(title,300)||!plain(author,200)||!matches(query,title))return null;
        String permission=canonicalLicense(license,version,licenseUrl);
        if(permission==null || source==null || !source.equals(provider))return null;
        URI page=web(landing),file=web(asset);
        if(page==null||file==null)return null;
        if(!source.equals("wordpress") || !CC0.equals(permission) ||
            !pair(page,"wordpress.org",WPOST,file,"pd.w.org",WIMAGE))return null;
        return new Artwork(title,author,"WordPress Photo Directory (vía Openverse)",page,permission,file);
    }

    private static boolean pair(URI a,String ah,Pattern ap,URI b,String bh,Pattern bp){
        if(!ah.equals(a.getHost())||!bh.equals(b.getHost()))return false;
        Matcher am=ap.matcher(a.getRawPath()),bm=bp.matcher(b.getRawPath());
        return am.matches()&&bm.matches()&&am.group(1).equals(bm.group(1));
    }

    private static String canonicalLicense(String license,String version,String raw){
        final String expected="cc0".equals(license)&&"1.0".equals(version)?CC0:null;
        if(expected==null||raw==null)return null;
        // Some records use HTTP solely in license *metadata*. It is never fetched.
        String normalized=raw.startsWith("http://")?"https://"+raw.substring(7):raw;
        return expected.equals(normalized)?expected:null;
    }
    private static URI web(String value){
        if(value==null||value.length()>600)return null;
        try{
            URI uri=new URI(value);
            return "https".equals(uri.getScheme())&&uri.getHost()!=null&&uri.getPort()==-1&&
                uri.getUserInfo()==null&&uri.getRawQuery()==null&&uri.getRawFragment()==null&&
                uri.getRawPath()!=null?uri:null;
        }catch(URISyntaxException e){return null;}
    }
    private static boolean plain(String value,int limit){
        if(value==null||value.isEmpty()||value.length()>limit||value.trim().isEmpty())return false;
        return value.codePoints().noneMatch(cp->Character.isISOControl(cp)||
            Character.getType(cp)==Character.FORMAT||cp==0x2028||cp==0x2029);
    }
    private static String[] words(String title){return CoverSearchPlan.key(title).split(" ");}
    private static boolean matches(String query,String title){
        if(query(query)==null)return false;
        Set<String> target=new HashSet<>();
        for(String word:words(title))target.add(word);
        boolean any=false;
        // A single-character token can carry the whole distinction
        // (e.g. 赤 vs 青, or the F in F-Zero). Keep every lexical term.
        for(String word:words(query)) if(word.codePoints().anyMatch(Character::isLetterOrDigit)){
            if(!target.contains(word))return false;
            any=true;
        }
        return any;
    }
}
