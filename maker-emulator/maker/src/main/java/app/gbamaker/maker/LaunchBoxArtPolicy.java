package app.gbamaker.maker;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.regex.Pattern;

/** Navigation is a manual browser session; only a selected direct raster can be imported. */
final class LaunchBoxArtPolicy {
    static final String HOME="https://gamesdb.launchbox-app.com/";
    private static final String SITE="gamesdb.launchbox-app.com", CDN="images.launchbox-app.com";
    private static final String CREDIT="LaunchBox · imagen del editor (derecho de uso confirmado)";
    private static final Pattern FILE=Pattern.compile("/(?:r[0-9]{1,4}_)?[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}[.](?:png|jpg|jpeg)",Pattern.CASE_INSENSITIVE);
    // This exact public stylesheet is packaged offline; resource() still denies the CDN.
    static final String CSS_URL="https://cdn.jsdelivr.net/npm/bootstrap@5.3.9/dist/css/bootstrap.min.css";
    static final String CSS_ASSET="launchbox/bootstrap-5.3.9.min.css";
    static boolean responsiveCss(String url,boolean mainFrame,String method){
        return !mainFrame&&"GET".equals(method)&&CSS_URL.equals(url);
    }
    static final int MAX_IMAGE=6*1024*1024;
    private LaunchBoxArtPolicy(){}

    /** A normal public browser route, opened only after the user confirms the displayed query. */
    static String searchUrl(String userTitle){
        String title=userTitle==null?"":userTitle.trim();
        if(title.length()<2||title.length()>120||title.equals("..")||
            title.contains("/")||title.indexOf('\\')>=0||
            title.codePoints().anyMatch(c->Character.isISOControl(c)||Character.getType(c)==Character.FORMAT))
            return null;
        try{
            String encoded=java.net.URLEncoder.encode(title,"UTF-8");
            String url=HOME+"games/results/"+encoded.replace("+","%20")
                +"?platform=Nintendo+Game+Boy+Advance&searchText="+encoded
                +"+platform%3ANintendo+Game+Boy+Advance";
            return page(url)?url:null;
        }catch(java.io.UnsupportedEncodingException impossible){return null;}
    }

    private static URI parsed(String value){
        if(value==null||value.length()>1500)return null;
        try{
            URI uri=new URI(value);
            if(!"https".equals(uri.getScheme()) ||
                !(SITE.equals(uri.getRawAuthority())||CDN.equals(uri.getRawAuthority())))return null;
            String path=uri.getPath();
            if(path==null||path.isEmpty()||path.indexOf('\\')>=0||path.indexOf('%')>=0||
                path.codePoints().anyMatch(Character::isISOControl))return null;
            for(String segment:path.split("/"))if(segment.equals(".")||segment.equals(".."))return null;
            String raw=uri.getRawPath().toLowerCase(java.util.Locale.ROOT);
            if(raw.contains("%2f")||raw.contains("%5c"))return null;
            return uri;
        }catch(URISyntaxException e){return null;}
    }
    static boolean page(String value){
        URI url=parsed(value);
        if(url==null||!SITE.equals(url.getHost()))return false;
        String path=url.getPath();
        return path.equals("/")||path.equals("/games")||path.startsWith("/games/details/")||
            path.startsWith("/games/images/")||branch(path,"/games/search")||
            branch(path,"/games/results")||path.equals("/platforms")||path.startsWith("/platforms/");
    }
    private static boolean branch(String path,String base){return path.equals(base)||path.startsWith(base+"/");}
    static boolean resource(String value){
        URI url=parsed(value);
        if(url==null)return false;
        if(CDN.equals(url.getHost()))return true; // site may load CDN thumbnail derivatives for display only
        String path=url.getPath();
        return page(value)||(!path.toLowerCase(java.util.Locale.ROOT).endsWith(".zip")
            &&!path.matches("(?i)/(account|admin|moderation|register|handlers)(/.*)?"));
    }
    static boolean directImage(String value){
        URI url=parsed(value);
        return url!=null&&CDN.equals(url.getHost())&&url.getRawFragment()==null&&url.getRawQuery()==null
            &&FILE.matcher(url.getRawPath()).matches();
    }
    static boolean selectedImage(String direct,String referringPage,boolean userGesture){
        return userGesture&&page(referringPage)&&directImage(direct);
    }
    static String mimeFor(String value){
        if(!directImage(value))return null;
        return value.toLowerCase(java.util.Locale.ROOT).endsWith(".png")?"image/png":"image/jpeg";
    }
    static boolean matchesSignature(String mime,byte[] bytes){
        if("image/jpeg".equals(mime))return bytes.length>=3&&(bytes[0]&255)==255&&(bytes[1]&255)==216&&(bytes[2]&255)==255;
        if(!"image/png".equals(mime)||bytes.length<8)return false;
        int[] signature={137,80,78,71,13,10,26,10};
        for(int i=0;i<signature.length;i++)if((bytes[i]&255)!=signature[i])return false;
        return true;
    }
    static boolean attribution(String text){return text!=null&&text.startsWith(CREDIT+"\n");}
    static String credit(String page,String image){
        if(!selectedImage(image,page,true))throw new IllegalArgumentException("La imagen no pertenece a LaunchBox.");
        String source=HOME;
        URI uri=parsed(page);
        if(uri.getPath().startsWith("/games/images/")||uri.getPath().startsWith("/games/details/"))
            source=HOME+uri.getRawPath().substring(1);
        return CREDIT+"\nImagen seleccionada manualmente en LaunchBox. Arte de sus titulares; la ficha no concede derechos sobre él.\n"
            +source+"\n"+image+"\nAdaptación: redimensionada como ícono.";
    }
}
