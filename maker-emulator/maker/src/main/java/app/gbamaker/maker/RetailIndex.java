package app.gbamaker.maker;

import android.util.AtomicFile;
import android.util.JsonReader;
import java.io.*;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.zip.GZIPInputStream;
import javax.net.ssl.HttpsURLConnection;

/** Generic public index. Neither input title, file path, cartridge code nor hash is sent. */
final class RetailIndex {
    static final String BASE="https://api.github.com/repos/libretro-thumbnails/Nintendo_-_Game_Boy_Advance/git/trees/";
    private static final String[] DIRECTORIES={"Named_Boxarts","Named_Titles","Named_Snaps"};
    private static final long TTL=24*60*60*1000L, STALE_TTL=7*TTL;
    private static final int JSON_BYTES=9*1024*1024, CACHE_BYTES=3*1024*1024;
    static final class Snapshot {
        final List<String> paths;
        final boolean cached;
        Snapshot(List<String> paths,boolean cached){this.paths=paths;this.cached=cached;}
    }
    private RetailIndex(){}

    static synchronized Snapshot load(File cacheDirectory) throws IOException {
        AtomicFile store=new AtomicFile(new File(cacheDirectory,"libretro-gba-index-v1"));
        long age=System.currentTimeMillis()-store.getBaseFile().lastModified();
        List<String> previous=age>=0&&age<=STALE_TTL?readCache(store):Collections.emptyList();
        if(age<TTL && !previous.isEmpty())return new Snapshot(previous,false);
        try{
            long deadline=android.os.SystemClock.elapsedRealtime()+30000L;
            Tree all;
            try{all=readTree("master?recursive=1","",JSON_BYTES,deadline);}
            catch(IndexTooLarge limit){all=new Tree();all.truncated=true;}
            if(all.truncated){
                Tree root=readTree("master","",64*1024,deadline);
                if(root.truncated)throw new IOException("El catálogo de Libretro está incompleto.");
                List<String> assembled=new ArrayList<>();
                for(String dir:DIRECTORIES){
                    String sha=root.subtrees.get(dir);
                    if(sha==null)throw new IOException("No encontré la colección "+dir+" de Libretro.");
                    Tree part=readTree(sha,dir+"/",JSON_BYTES,deadline);
                    if(part.truncated)throw new IOException("La colección "+dir+" está incompleta.");
                    assembled.addAll(part.paths);
                    if(assembled.size()>RetailCoverCatalog.MAX_PATHS)throw new IOException("Catálogo demasiado grande.");
                }
                all.paths=assembled;
            }
            if(all.paths.isEmpty())throw new IOException("No encontré imágenes en el catálogo de Libretro.");
            writeCache(store,all.paths);
            return new Snapshot(all.paths,false);
        }catch(IOException failure){
            if(!previous.isEmpty()&&!Thread.currentThread().isInterrupted())return new Snapshot(previous,true);
            throw failure;
        }
    }

    private static List<String> readCache(AtomicFile store) {
        List<String> paths=new ArrayList<>();
        if(store.getBaseFile().length()>CACHE_BYTES)return paths;
        try(BufferedReader in=new BufferedReader(new InputStreamReader(store.openRead(),StandardCharsets.UTF_8))){
            for(String path;(path=in.readLine())!=null;){
                if(!RetailCoverCatalog.validPath(path)||paths.size()>=RetailCoverCatalog.MAX_PATHS)return Collections.emptyList();
                paths.add(path);
            }
            return paths;
        }catch(IOException e){return Collections.emptyList();}
    }

    private static void writeCache(AtomicFile store,List<String> paths){
        FileOutputStream out=null;
        try{
            out=store.startWrite();
            for(String path:paths){
                out.write(path.getBytes(StandardCharsets.UTF_8));
                out.write('\n');
                if(out.getChannel().position()>CACHE_BYTES)throw new IOException("El índice supera el límite local.");
            }
            store.finishWrite(out);
        }catch(IOException e){if(out!=null)store.failWrite(out);}
    }

    private static final class Tree {
        List<String> paths=new ArrayList<>();
        final Map<String,String> subtrees=new HashMap<>();
        boolean truncated;
    }

    private static final class IndexTooLarge extends IOException{
        IndexTooLarge(){super("El catálogo supera el límite de descarga.");}
    }

    private static Tree readTree(String ref,String prefix,int cap,long deadline) throws IOException {
        if(!"master".equals(ref)&&!"master?recursive=1".equals(ref)&&!ref.matches("[a-f0-9]{40}"))
            throw new IOException("Referencia del catálogo no válida.");
        HttpsURLConnection request=(HttpsURLConnection)new URL(BASE+ref).openConnection();
        request.setInstanceFollowRedirects(false);
        long remaining=deadline-android.os.SystemClock.elapsedRealtime();
        if(remaining<=0)throw new IOException("La descarga del índice tardó demasiado.");
        request.setConnectTimeout((int)Math.min(remaining,7000));
        request.setReadTimeout((int)Math.min(remaining,7000));
        request.setRequestProperty("User-Agent","GBA2APK-Maker (https://github.com/Leonisaurov/GBA2APK)");
        request.setRequestProperty("Accept","application/vnd.github+json");
        request.setRequestProperty("Accept-Encoding","gzip");
        try{
            if(Thread.currentThread().isInterrupted())throw new InterruptedIOException();
            int status=request.getResponseCode();
            if(status==403||status==429)throw new IOException("GitHub limitó la consulta del catálogo; inténtalo más tarde.");
            if(status!=200)throw new IOException("El catálogo de Libretro respondió HTTP "+status+".");
            String mime=request.getContentType();
            if(mime==null||!mime.toLowerCase(Locale.ROOT).contains("json"))throw new IOException("El índice de Libretro no tiene formato JSON.");
            if(request.getContentLength()>cap)throw new IndexTooLarge();
            try(InputStream raw=request.getInputStream();
                InputStream bounded=new Bounded("gzip".equalsIgnoreCase(request.getContentEncoding())?new GZIPInputStream(raw):raw,cap,deadline);
                JsonReader json=new JsonReader(new InputStreamReader(bounded,StandardCharsets.UTF_8))){
                return parse(json,prefix);
            }catch(IllegalStateException e){throw new IOException("Índice de Libretro inválido.",e);}
        }finally{request.disconnect();}
    }

    private static Tree parse(JsonReader json,String prefix)throws IOException{
        Tree tree=new Tree();
        int count=0;
        boolean sawTree=false,sawTruncated=false;
        json.beginObject();
        while(json.hasNext()){
            String field=json.nextName();
            if(field.equals("truncated")){tree.truncated=json.nextBoolean();sawTruncated=true;continue;}
            if(!field.equals("tree")){json.skipValue();continue;}
            sawTree=true;
            json.beginArray();
            while(json.hasNext()){
                if(++count>RetailCoverCatalog.MAX_PATHS)throw new IndexTooLarge();
                String path="",type="",mode="",sha="";
                long bytes=-1;
                json.beginObject();
                while(json.hasNext()){
                    switch(json.nextName()){
                        case "path":path=json.nextString();break;
                        case "type":type=json.nextString();break;
                        case "mode":mode=json.nextString();break;
                        case "sha":sha=json.nextString();break;
                        case "size":bytes=json.nextLong();break;
                        default:json.skipValue();
                    }
                }
                json.endObject();
                if(type.equals("tree")&&mode.equals("040000")&&Arrays.asList(DIRECTORIES).contains(path)&&sha.matches("[a-f0-9]{40}"))
                    tree.subtrees.put(path,sha);
                else if(type.equals("blob")&&mode.equals("100644")&&bytes>0&&bytes<=2*1024*1024
                    &&RetailCoverCatalog.validPath(prefix+path))tree.paths.add(prefix+path);
            }
            json.endArray();
        }
        json.endObject();
        if(!sawTree||!sawTruncated||json.peek()!=android.util.JsonToken.END_DOCUMENT)
            throw new IOException("Índice de Libretro incompleto.");
        return tree;
    }

    private static final class Bounded extends FilterInputStream{
        final int cap;
        final long deadline;
        int count;
        Bounded(InputStream in,int cap,long deadline){super(in);this.cap=cap;this.deadline=deadline;}
        private void budget()throws IOException{
            if(Thread.currentThread().isInterrupted())throw new InterruptedIOException();
            if(android.os.SystemClock.elapsedRealtime()>deadline)throw new IOException("La descarga del índice tardó demasiado.");
        }
        @Override public int read(byte[] buffer,int start,int length)throws IOException{
            budget();
            int n=super.read(buffer,start,Math.min(length,cap-count+1));
            if(n>0&&(count+=n)>cap)throw new IndexTooLarge();
            return n;
        }
        @Override public int read()throws IOException{
            budget();int b=super.read();
            if(b>=0&&++count>cap)throw new IndexTooLarge();
            return b;
        }
    }
}
