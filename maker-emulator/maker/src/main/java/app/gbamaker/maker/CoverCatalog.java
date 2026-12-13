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

    static final class Cover {
        final String title, image, page, license, author, credit, description, editionLabel, regionLabel;
        final OpenversePolicy.Artwork themedPhoto;
        Cover(String title, String image, String page, String license, String author, String credit, String description) {
            this(title,image,page,license,author,credit,description,"","");
        }
        Cover(String title,String image,String page,String license,String author,String credit,String description,String editionLabel,String regionLabel){
            this.title=title; this.image=image; this.page=page; this.license=license; this.author=author; this.credit=credit; this.description=description;
            this.editionLabel=editionLabel;this.regionLabel=regionLabel; this.themedPhoto=null;
        }
        Cover(OpenversePolicy.Artwork image){
            title=image.title;this.image=image.asset;page=image.landing;license=image.license;author=image.author;
            credit=image.attribution();description="Foto temática de WordPress, encontrada en Openverse.";themedPhoto=image;editionLabel="";regionLabel="";
        }
        boolean samePreview(Cover other){
            return title.equals(other.title)&&image.equals(other.image)&&page.equals(other.page)
                &&license.equals(other.license)&&author.equals(other.author)&&credit.equals(other.credit)
                &&description.equals(other.description)&&editionLabel.equals(other.editionLabel)
                &&regionLabel.equals(other.regionLabel)&&sourceLabel().equals(other.sourceLabel());
        }
        boolean privateCover(){return RetailCoverCatalog.allowed(image);}
        String sourceLabel(){
            if(themedPhoto!=null)return themedPhoto.source;
            if(privateCover())return "Libretro · arte del editor";
            return "Wikimedia Commons";
        }
        String shortLicense(){
            if(themedPhoto!=null)return themedPhoto.shortLicense();
            if(privateCover())return "Arte de sus titulares";
            return license.contains("/publicdomain/")?"CC0":"CC BY 4.0";
        }
        String name() { return title.startsWith("File:")?title.substring(5):title; }
        String attribution() {
            if(privateCover()||themedPhoto!=null)return credit;
            return name()+"\n"+(author.isEmpty()?"":author+"\n")+(credit.isEmpty()?"":credit+"\n")
                +page+"\n"+license+"\nAdaptación: redimensionada para usarse como ícono.\n";
        }
    }

    static List<Cover> search(CoverSearchPlan plan) throws IOException, JSONException {
        Map<String,Cover> unique=new LinkedHashMap<>();
        for(int i=0;i<plan.count();i++){
            String query=URLEncoder.encode(plan.query(i),"UTF-8");
            String url=API+"?action=query&format=json&formatversion=2&generator=search&gsrnamespace=6"
                +"&gsrlimit="+CoverSearchPlan.PER_QUERY+"&gsrsearch="+query+"&prop=imageinfo&iiprop=url%7Cmime%7Csize%7Cextmetadata"
                +"&iiurlwidth=384&iiextmetadatafilter=LicenseShortName%7CLicenseUrl%7CArtist%7CCredit%7CRestrictions%7CNonFree%7CImageDescription";
            try{
                JSONObject response=new JSONObject(new String(request(url,MAX_JSON,true),StandardCharsets.UTF_8));
                if(response.has("error"))throw new IOException("Wikimedia no pudo procesar la búsqueda.");
                for(Cover cover:parse(response)){
                    if(plan.score(cover.name(),cover.description)>=0)unique.putIfAbsent(cover.page,cover);
                }
            }catch(IOException | JSONException failure){
                // In particular never continue querying after a rate limit.
                if(unique.isEmpty())throw failure;
                break;
            }
        }
        List<Cover> ranked=new ArrayList<>(unique.values());
        ranked.sort(Comparator.comparingInt((Cover c)->plan.score(c.name(),c.description)).reversed()
            .thenComparing(Cover::name));
        return ranked.subList(0,Math.min(CoverSearchPlan.MAX_RESULTS,ranked.size()));
    }

    static List<Cover> parse(JSONObject result) {
        ArrayList<Cover> covers=new ArrayList<>();
        JSONObject query=result.optJSONObject("query");
        JSONArray pages=query==null?null:query.optJSONArray("pages");
        for(int i=0;pages!=null && i<Math.min(CoverSearchPlan.PER_QUERY,pages.length());i++){
            JSONObject page=pages.optJSONObject(i);
            if(page==null || page.optInt("ns",-1)!=6) continue;
            JSONArray info=page.optJSONArray("imageinfo");
            if(info==null || info.length()!=1) continue;
            JSONObject image=info.optJSONObject(0);
            if(image==null || !imageMime(image.optString("mime"))) continue;
            JSONObject metadata=image.optJSONObject("extmetadata");
            if(metadata==null || !value(metadata,"Restrictions").trim().isEmpty() ||
                !value(metadata,"NonFree").trim().isEmpty()) continue;
            String name=value(metadata,"LicenseShortName").trim();
            String license=CoverCatalogPolicy.license(name,value(metadata,"LicenseUrl").trim());
            if(license==null)continue;
            boolean by=name.equals("CC BY 4.0");
            String author=plain(value(metadata,"Artist")), credit=plain(value(metadata,"Credit"));
            if(by && (author.isEmpty() || author.equalsIgnoreCase("unknown"))) continue;
            if(author.length()>1200 || credit.length()>1600) continue; // Do not truncate credits.
            String title=page.optString("title"), thumb=image.optString("thumburl"), source=image.optString("descriptionurl");
            if(title.length()<=5 || title.length()>250 || !title.startsWith("File:") ||
                !CoverCatalogPolicy.thumbnail(thumb) ||
                !allowed(source,"commons.wikimedia.org","/wiki/File:")) continue;
            String summary=value(metadata,"ImageDescription");
            summary=summary.length()>4096?"":plain(summary);
            covers.add(new Cover(title,thumb,source,license,author,credit,summary));
        }
        return covers;
    }

    static List<Cover> retailCovers(RetailIndex.Snapshot index,String title,String alias,int region,String localCodeHint){
        List<Cover> covers=new ArrayList<>();
        for(RetailCoverCatalog.Entry e:RetailCoverCatalog.find(index.paths,title,alias,region,localCodeHint))
            covers.add(new Cover(e.title,e.url,e.page,"", "",e.credit(),"Imagen de la edición indicada, no implica permiso ni aprobación del editor.",e.editionLabel,e.regionLabel));
        return covers;
    }

    static byte[] thumbnail(Cover cover) throws IOException {
        return cover.themedPhoto==null?request(cover.image,MAX_IMAGE,false):OpenverseSearch.download(cover.themedPhoto);
    }

    static final String ORIGINAL_CREDIT="Diseño original generado en tu dispositivo por GBA2APK Maker. No es una portada oficial.";

    static byte[] originalIcon(CoverIdentity.Art art,int style) throws IOException {
        if(style<0 || style>=CoverGalleryPlan.LOCAL_LABELS.length)throw new IOException("Diseño local desconocido.");
        android.graphics.Bitmap icon=android.graphics.Bitmap.createBitmap(192,192,android.graphics.Bitmap.Config.ARGB_8888);
        android.graphics.Bitmap tile=android.graphics.Bitmap.createBitmap(24,24,android.graphics.Bitmap.Config.ARGB_8888);
        try {
            android.graphics.Canvas canvas=new android.graphics.Canvas(tile);
            android.graphics.Paint brush=new android.graphics.Paint();
            canvas.drawColor(0xff172439);
            brush.setColor(art.color);
            for(int row=1;row<23;row++){
                int cut=Math.max(0,4-Math.min(row-1,22-row));
                canvas.drawRect(1+cut,row,23-cut,row+1,brush);
            }
            brush.setColor(0xff172439);
            canvas.drawRect(3,15,21,21,brush);
            if(style==0){
                for(int y=4;y<=13;y++){
                    int half=5-Math.abs(8-y);
                    if(half<=0)continue;
                    brush.setColor(0xffc6ffe3);
                    canvas.drawRect(12-half,y,12+half,y+1,brush);
                    brush.setColor(0xff75d6bf);
                    canvas.drawRect(12,y,12+half,y+1,brush);
                }
                brush.setColor(0xfff6f7df);
                int star=5+(art.seed&3);
                canvas.drawRect(star,5,star+1,6,brush);
                canvas.drawRect(17,10,18,11,brush);
            }else if(style==1){
                brush.setColor(0xfff6e6b2);
                canvas.drawRect(5,5,19,13,brush);
                brush.setColor(0xff172439);
                canvas.drawRect(9,6,15,12,brush);
                canvas.drawRect(6,9,8,10,brush);
                canvas.drawRect(17,8,18,9,brush);
                canvas.drawRect(16,10,17,11,brush);
                brush.setColor(0xff75d6bf);
                canvas.drawRect(10,7,14,11,brush);
            }else{
                brush.setColor(0xff172439);
                canvas.drawRect(7,4,17,14,brush);
                brush.setColor(0xfff6e6b2);
                canvas.drawRect(8,5,16,13,brush);
                brush.setColor(art.color);
                canvas.drawRect(9,6,15,12,brush);
                brush.setColor(0xfff6e6b2);
                canvas.drawRect(11,7,13,11,brush);
                canvas.drawRect(10,8,14,10,brush);
            }
            brush.setColor(0xfff6f7df);
            brush.setTextAlign(android.graphics.Paint.Align.CENTER);
            brush.setTypeface(android.graphics.Typeface.create(android.graphics.Typeface.MONOSPACE,android.graphics.Typeface.BOLD));
            brush.setTextSize(6);
            canvas.drawText(art.initials,12,20,brush);
            new android.graphics.Canvas(icon).drawBitmap(tile,null,new android.graphics.Rect(0,0,192,192),null);
            ByteArrayOutputStream out=new ByteArrayOutputStream();
            if(!icon.compress(android.graphics.Bitmap.CompressFormat.PNG,100,out))
                throw new IOException("No pude crear el ícono de este juego.");
            byte[] bytes=out.toByteArray();
            TemplateApk.verifyIcon(bytes);
            return bytes;
        } finally { tile.recycle();icon.recycle(); }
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

    private static byte[] request(String address,int cap,boolean json) throws IOException {
        if(!(json?allowed(address,"commons.wikimedia.org","/w/api.php"):(CoverCatalogPolicy.thumbnail(address) || RetailCoverCatalog.allowed(address))))
            throw new IOException("El catálogo devolvió una dirección no admitida.");
        HttpsURLConnection connection=(HttpsURLConnection)new URL(address).openConnection();
        connection.setInstanceFollowRedirects(false);
        connection.setConnectTimeout(6000);
        connection.setReadTimeout(6000);
        connection.setRequestProperty("User-Agent",UA);
        connection.setRequestProperty("Accept",json?"application/json":"image/png, image/jpeg");
        try{
            int status=connection.getResponseCode();
            if(status==429)throw new CoverGalleryPlan.Throttled();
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
