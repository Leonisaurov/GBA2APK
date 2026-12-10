package app.gbamaker.maker;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import javax.net.ssl.HttpsURLConnection;

/** A single, bounded preview requested only after a gesture in the manual gallery. */
final class LaunchBoxArtDownload {
    private LaunchBoxArtDownload(){}
    static byte[] preview(String image,String page) throws IOException {
        if(!LaunchBoxArtPolicy.selectedImage(image,page,true))throw new IOException("La imagen no pertenece a la galería admitida.");
        String expected=LaunchBoxArtPolicy.mimeFor(image);
        HttpsURLConnection http=(HttpsURLConnection)new URL(image).openConnection();
        http.setInstanceFollowRedirects(false);
        http.setUseCaches(false);
        http.setConnectTimeout(5000);
        http.setReadTimeout(5000);
        http.setRequestProperty("Accept",expected);
        http.setRequestProperty("User-Agent","GBA2APK-Maker (https://github.com/Leonisaurov/GBA2APK)");
        long deadline=System.nanoTime()+16_000_000_000L;
        try{
            if(http.getResponseCode()!=200)throw new IOException("La imagen directa no está disponible.");
            String type=http.getContentType();
            if(type==null||!expected.equalsIgnoreCase(type.split(";",2)[0].trim()))
                throw new IOException("LaunchBox no devolvió una imagen del formato esperado.");
            if(http.getContentLengthLong()>LaunchBoxArtPolicy.MAX_IMAGE)throw new IOException("La imagen supera 6 MiB.");
            try(InputStream in=http.getInputStream();ByteArrayOutputStream out=new ByteArrayOutputStream()){
                byte[] buffer=new byte[8192];
                for(int n;(n=in.read(buffer))!=-1;){
                    if(Thread.currentThread().isInterrupted()||System.nanoTime()-deadline>0)
                        throw new IOException("Se canceló o venció la descarga.");
                    if(n>LaunchBoxArtPolicy.MAX_IMAGE-out.size())throw new IOException("La imagen supera 6 MiB.");
                    out.write(buffer,0,n);
                }
                byte[] bytes=out.toByteArray();
                if(!LaunchBoxArtPolicy.matchesSignature(expected,bytes))throw new IOException("La imagen no es válida.");
                return GameArtwork.fromImage(new java.io.ByteArrayInputStream(bytes));
            }
        }finally{http.disconnect();}
    }
}
