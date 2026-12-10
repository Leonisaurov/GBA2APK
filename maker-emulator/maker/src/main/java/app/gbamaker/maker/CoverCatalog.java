package app.gbamaker.maker;

import android.text.Html;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import javax.net.ssl.HttpsURLConnection;
import org.json.*;

/** Optional search: the only game information leaving Maker is the confirmed search text. */
final class CoverCatalog {
    private static final String API = "https://commons.wikimedia.org/w/api.php";
    private static final String UA = "GBA2APK-Maker (https://github.com/Leonisaurov/GBA2APK)";
    private static final int MAX_JSON = 256 * 1024, MAX_IMAGE = 2 * 1024 * 1024;
    private static final String CC0 = "https://creativecommons.org/publicdomain/zero/1.0/";
    private static final String BY = "https://creativecommons.org/licenses/by/4.0/";

    static final class Cover {
        final String title, image, page, license, author, credit;
        Cover(String title, String image, String page, String license, String author, String credit) {
            this.title=title; this.image=image; this.page=page; this.license=license; this.author=author; this.credit=credit;
        }
        String name() { return title.startsWith("File:")?title.substring(5):title; }
        String attribution() {
            return name()+"\n"+(author.isEmpty()?"":author+"\n")+(credit.isEmpty()?"":credit+"\n")
                +page+"\n"+license+"\nAdaptación: redimensionada para usarse como ícono.\n";
        }
    }

    static List<Cover> search(String title) throws IOException, JSONException {
        String expression=title.replaceAll("[^\\p{L}\\p{N} .,'’&-]", " ").trim();
        if(expression.length()<2 || expression.length()>120) throw new IOException("Escribe un título de 2 a 120 caracteres.");
        String query=URLEncoder.encode("\""+expression+"\" \"Game Boy Advance\" (cover OR boxart OR portada)", "UTF-8");
        String url=API+"?action=query&format=json&formatversion=2&generator=search&gsrnamespace=6"
            +"&gsrlimit=5&gsrsearch="+query+"&prop=imageinfo&iiprop=url%7Cmime%7Csize%7Cextmetadata"
            +"&iiurlwidth=384&iiextmetadatafilter=LicenseShortName%7CLicenseUrl%7CArtist%7CCredit%7CRestrictions%7CNonFree";
        return parse(new JSONObject(new String(request(url,"commons.wikimedia.org",MAX_JSON,true),StandardCharsets.UTF_8)));
    }

    static List<Cover> parse(JSONObject result) {
        ArrayList<Cover> covers=new ArrayList<>();
        JSONObject query=result.optJSONObject("query");
        JSONArray pages=query==null?null:query.optJSONArray("pages");
        for(int i=0;pages!=null && i<Math.min(5,pages.length());i++){
            JSONObject page=pages.optJSONObject(i);
            if(page==null || page.optInt("ns",-1)!=6) continue;
            JSONArray info=page.optJSONArray("imageinfo");
            if(info==null || info.length()!=1) continue;
            JSONObject image=info.optJSONObject(0);
            if(image==null || !imageMime(image.optString("mime"))) continue;
            JSONObject metadata=image.optJSONObject("extmetadata");
            if(metadata==null || !value(metadata,"Restrictions").trim().isEmpty() ||
                !value(metadata,"NonFree").trim().isEmpty()) continue;
            String name=value(metadata,"LicenseShortName").trim(), license=value(metadata,"LicenseUrl").trim();
            boolean cc0=name.equals("CC0") && CC0.equals(license);
            boolean by=name.equals("CC BY 4.0") && BY.equals(license);
            if(!cc0 && !by)continue;
            String author=plain(value(metadata,"Artist")), credit=plain(value(metadata,"Credit"));
            if(by && (author.isEmpty() || author.equalsIgnoreCase("unknown"))) continue;
            if(author.length()>1200 || credit.length()>1600) continue; // Do not truncate credits.
            String title=page.optString("title"), thumb=image.optString("thumburl"), source=image.optString("descriptionurl");
            if(title.length()<=5 || title.length()>250 || !title.startsWith("File:") ||
                !allowed(thumb,"upload.wikimedia.org","/wikipedia/commons/") ||
                !allowed(source,"commons.wikimedia.org","/wiki/File:")) continue;
            covers.add(new Cover(title,thumb,source,license,author,credit));
        }
        return covers;
    }

    static byte[] thumbnail(Cover cover) throws IOException {
        return request(cover.image,"upload.wikimedia.org",MAX_IMAGE,false);
    }

    private static String value(JSONObject object,String field){
        JSONObject meta=object.optJSONObject(field);
        return meta==null?"":meta.optString("value","");
    }

    private static String plain(String text){
        return Html.fromHtml(text,Html.FROM_HTML_MODE_LEGACY).toString()
            .replaceAll("[\\p{Cc}\\p{Cf}]"," ").trim();
    }

    private static boolean allowed(String value,String host,String path){
        try{
            URI uri=new URI(value);
            return "https".equals(uri.getScheme()) && host.equals(uri.getHost()) &&
                uri.getPort()==-1 && uri.getRawUserInfo()==null &&
                uri.getRawPath().startsWith(path);
        }catch(URISyntaxException | RuntimeException e){return false;}
    }

    private static boolean imageMime(String type){
        return "image/png".equals(type) || "image/jpeg".equals(type);
    }

    private static byte[] request(String address,String host,int cap,boolean json) throws IOException {
        if(!allowed(address,host,json?"/w/api.php":"/wikipedia/commons/"))
            throw new IOException("El catálogo devolvió una dirección no admitida.");
        HttpsURLConnection connection=(HttpsURLConnection)new URL(address).openConnection();
        connection.setInstanceFollowRedirects(false);
        connection.setConnectTimeout(6000);
        connection.setReadTimeout(6000);
        connection.setRequestProperty("User-Agent",UA);
        connection.setRequestProperty("Accept",json?"application/json":"image/png, image/jpeg");
        try{
            int status=connection.getResponseCode();
            if(status==429)throw new IOException("El catálogo está limitando consultas. Intenta más tarde.");
            if(status!=200)throw new IOException("El catálogo no está disponible.");
            String type=connection.getContentType();
            if(type==null || !(json?type.split(";",2)[0].trim().equals("application/json")
                                    :imageMime(type.split(";",2)[0].trim())))
                throw new IOException("El catálogo devolvió un formato inesperado.");
            if(connection.getContentLength()>cap)throw new IOException("La respuesta del catálogo es demasiado grande.");
            try(InputStream in=connection.getInputStream(); ByteArrayOutputStream out=new ByteArrayOutputStream()){
                byte[] buf=new byte[4096];
                for(int count;(count=in.read(buf))!=-1;){
                    if(count>cap-out.size())throw new IOException("La respuesta del catálogo es demasiado grande.");
                    out.write(buf,0,count);
                }
                return out.toByteArray();
            }
        } finally {connection.disconnect();}
    }
}
