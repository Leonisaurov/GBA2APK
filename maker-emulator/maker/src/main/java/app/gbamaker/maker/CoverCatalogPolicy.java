package app.gbamaker.maker;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.regex.Pattern;

final class CoverCatalogPolicy {
    private static final String CC_HOST="creativecommons.org";
    private static final String CC0="/publicdomain/zero/1.0/", BY="/licenses/by/4.0/";
    private static final String COMMONS_THUMB_QUERY="utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail";
    private static final Pattern DEED=Pattern.compile("deed(?:\\.[a-zA-Z]{2,3}(?:[-_][a-zA-Z0-9]{2,8})*)?/?");
    private static final Pattern THUMB=Pattern.compile("/wikipedia/commons/thumb/([0-9a-f])/([0-9a-f]{2})/([^/]+)/([1-9][0-9]{0,3})px-([^/]+)");
    private CoverCatalogPolicy() {}

    // Browser reference only, not an image URL or an import/search provider.
    static final String LAUNCHBOX="https://gamesdb.launchbox-app.com/";
    static String launchBoxSearch(String text){
        String title=text==null?"":text.trim();
        if(title.length()<2||title.length()>120||title.contains("/")||title.contains("\\")||
            title.equals("..")||title.matches("(?s).*[\\p{Cc}\\p{Cf}].*"))
            return LAUNCHBOX;
        try{
            String encoded=java.net.URLEncoder.encode(title,"UTF-8");
            return LAUNCHBOX+"games/results/"+encoded.replace("+","%20")
                +"?platform=Nintendo+Game+Boy+Advance&searchText="+encoded+
                "+platform%3ANintendo+Game+Boy+Advance";
        }catch(java.io.UnsupportedEncodingException impossible){return LAUNCHBOX;}
    }

    static String license(String name,String address){
        String base="CC0".equals(name)?CC0:"CC BY 4.0".equals(name)?BY:null;
        if(base==null)return null;
        URI uri=parse(address);
        // Historical HTTP links are inert metadata. No HTTP request is made.
        if(uri==null || !("http".equals(uri.getScheme()) || "https".equals(uri.getScheme()))
            || !authority(uri,CC_HOST) || uri.getRawQuery()!=null || uri.getRawFragment()!=null)return null;
        String path=uri.getRawPath();
        if(!(path.equals(base) || path.equals(base.substring(0,base.length()-1)) ||
             (path.startsWith(base) && DEED.matcher(path.substring(base.length())).matches())))return null;
        return "https://"+CC_HOST+base;
    }

    static boolean thumbnail(String address){
        URI uri=parse(address);
        if(uri==null || !"https".equals(uri.getScheme())
            || !(authority(uri,"upload.wikimedia.org") || authority(uri,"thumb.wikimedia.org"))
            || uri.getRawFragment()!=null)return false;
        String query=uri.getRawQuery();
        if(query!=null && !COMMONS_THUMB_QUERY.equals(query))return false;
        String rawPath=uri.getRawPath().toLowerCase(java.util.Locale.ROOT);
        if(rawPath.contains("%2f") || rawPath.contains("%5c"))return false;
        String path=uri.getPath();
        if(path.indexOf('\\')>=0 || path.indexOf('%')>=0 ||
           path.codePoints().anyMatch(Character::isISOControl))return false;
        java.util.regex.Matcher match=THUMB.matcher(path);
        if(!match.matches() || !match.group(2).startsWith(match.group(1))
            || !match.group(3).equals(match.group(5)))return false;
        String file=match.group(3).toLowerCase(java.util.Locale.ROOT);
        return file.endsWith(".png") || file.endsWith(".jpg") || file.endsWith(".jpeg");
    }

    private static boolean authority(URI uri,String host){
        return host.equals(uri.getRawAuthority());
    }

    private static URI parse(String value){
        if(value==null)return null;
        try{return new URI(value);}catch(URISyntaxException ex){return null;}
    }
}
