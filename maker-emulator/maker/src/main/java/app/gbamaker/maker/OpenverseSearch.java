package app.gbamaker.maker;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URLEncoder;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import javax.net.ssl.HttpsURLConnection;

/** Call on a worker only after the user explicitly approved the exact visible query. */
final class OpenverseSearch {
    private static final String API="https://api.openverse.org/v1/images/";
    private static final String UA="GBA2APK-Maker (https://github.com/Leonisaurov/GBA2APK)";
    private static final int JSON_MAX=256*1024, JPEG_MAX=4*1024*1024;
    private OpenverseSearch(){}

    enum Collection {
        WORDPRESS("wordpress","cc0");
        final String id,licenseFilter;
        Collection(String id,String licenseFilter){this.id=id;this.licenseFilter=licenseFilter;}
    }

    static List<OpenversePolicy.Artwork> search(String userConfirmedQuery,Collection selected) throws IOException{
        String q=OpenversePolicy.query(userConfirmedQuery);
        if(q==null||!q.equals(userConfirmedQuery)||selected==null)return Collections.emptyList();
        String request=API+"?q="+URLEncoder.encode(q,"UTF-8")+"&license="+selected.licenseFilter
            +"&source="+selected.id+"&page_size="+OpenversePolicy.LIMIT;
        try{
            JSONObject json=new JSONObject(new String(get(request,"application/json",JSON_MAX),StandardCharsets.UTF_8));
            JSONArray data=json.optJSONArray("results");
            if(data==null||data.length()>OpenversePolicy.LIMIT)return Collections.emptyList();
            List<OpenversePolicy.Artwork> results=new ArrayList<>();
            Set<String> seen=new HashSet<>();
            for(int i=0;i<data.length();i++){
                JSONObject row=data.optJSONObject(i);
                if(row==null||!Boolean.FALSE.equals(row.opt("mature"))
                        ||!selected.id.equals(row.optString("source")))continue;
                OpenversePolicy.Artwork a=OpenversePolicy.accept(q,row.optString("title"),row.optString("creator"),
                    row.optString("source"),row.optString("provider"),row.optString("license"),
                    row.optString("license_version"),row.optString("license_url"),row.optString("foreign_landing_url"),
                    row.optString("url"));
                if(a!=null&&seen.add(a.landing))results.add(a);
            }
            return Collections.unmodifiableList(results);
        }catch(JSONException e){throw new IOException("Openverse no devolvió un catálogo válido.",e);}
    }

    static byte[] download(OpenversePolicy.Artwork image)throws IOException{
        if(image==null)throw new IOException("Imagen no seleccionada.");
        byte[] jpeg=get(image.asset,"image/jpeg",JPEG_MAX);
        if(jpeg.length<4||(jpeg[0]&255)!=0xff||(jpeg[1]&255)!=0xd8)
            throw new IOException("La fuente no devolvió una imagen JPEG válida.");
        return jpeg;
    }

    private static byte[] get(String target,String mime,int max)throws IOException{
        HttpsURLConnection c=(HttpsURLConnection)new URL(target).openConnection();
        c.setInstanceFollowRedirects(false);c.setUseCaches(false);
        c.setConnectTimeout(8000);c.setReadTimeout(10000);
        c.setRequestProperty("User-Agent",UA);
        c.setRequestProperty("Accept",mime);
        try{
            long deadline=System.nanoTime()+20_000_000_000L;
            int status=c.getResponseCode();
            if(status==429)throw new CoverGalleryPlan.Throttled();
            String type=c.getContentType();
            long size=c.getContentLengthLong();
            if(status!=200||type==null||!mime.equalsIgnoreCase(type.split(";",2)[0].trim())||size>max)
                throw new IOException("La fuente de Openverse no devolvió contenido admitido.");
            try(InputStream in=c.getInputStream();ByteArrayOutputStream out=new ByteArrayOutputStream()){
                byte[] buffer=new byte[8192];
                for(int n;(n=in.read(buffer))!=-1;){
                    if(Thread.currentThread().isInterrupted()||System.nanoTime()-deadline>0||n>max-out.size())
                        throw new IOException("La descarga de Openverse excedió el límite.");
                    out.write(buffer,0,n);
                }
                return out.toByteArray();
            }
        }finally{c.disconnect();}
    }
}
