package app.gbamaker.maker;

import java.io.*;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.zip.CRC32;
import java.util.regex.*;
import javax.net.ssl.HttpsURLConnection;

/** Resolve a public catalogue basename locally. Only the same public DAT URL is fetched for every game. */
final class CatalogRomEdition {
    static final String SOURCE="https://raw.githubusercontent.com/libretro/libretro-database/master/metadat/no-intro/Nintendo%20-%20Game%20Boy%20Advance.dat";
    private static final int MAX_ROM=32*1024*1024, MAX_DAT=2*1024*1024;
    private static final Pattern ROW=Pattern.compile("rom \\( name \"([^\"\\p{Cntrl}]+)\\.gba\" size ([0-9]{3,8}) crc ([A-F0-9]{8}) md5 [A-F0-9]{32} sha1 ([A-F0-9]{40}) serial \"([A-Z0-9]{4})\" \\)");
    static final class Identity {
        final String code,sha1; final long crc,size;
        Identity(String code,String sha1,long crc,long size){this.code=code;this.sha1=sha1;this.crc=crc;this.size=size;}
    }
    private static final long MAX_AGE=24*60*60*1000L, MAX_OFFLINE_AGE=7*MAX_AGE;
    interface Fetch {byte[] load()throws IOException;}
    static String resolve(File rom,File cacheDirectory)throws IOException{
        Identity id=identifyLocally(rom);
        if(id==null)return null;
        File cached=cacheDirectory==null?null:new File(cacheDirectory,"no-intro-gba-editions-v1.dat");
        return resolve(id,cached,System.currentTimeMillis(),CatalogRomEdition::download);
    }
    static String resolve(Identity id,File cached,long now,Fetch fetch)throws IOException{
        long modified=cached!=null&&cached.isFile()?cached.lastModified():0;
        long age=modified>0&&modified<=now?now-modified:Long.MAX_VALUE;
        if(age<MAX_AGE)try{
            return readCache(cached,id);
        }catch(IOException ignored){ /* Refresh an unreadable cache. */ }
        byte[] snapshot;
        try{snapshot=fetch.load();}
        catch(IOException refreshFailed){
            // Do not turn cancellation into a post-cancel presentation.
            if(!Thread.currentThread().isInterrupted()&&age<MAX_OFFLINE_AGE)try{
                String result=readCache(cached,id);
                if(result!=null)return result;
            }catch(IOException ignored){ /* Keep the refresh error. */ }
            throw refreshFailed;
        }
        // Fresh ambiguous/invalid data fails closed, never falls back.
        String result=match(snapshot,id);
        if(cached!=null)store(cached,snapshot);
        return result;
    }
    private static String readCache(File cached,Identity id)throws IOException{
        if(cached.length()>MAX_DAT)throw new IOException("Índice local de ediciones demasiado grande");
        return match(java.nio.file.Files.readAllBytes(cached.toPath()),id);
    }
    private static byte[] download()throws IOException{
        HttpsURLConnection c=(HttpsURLConnection)new URL(SOURCE).openConnection();
        try {
            c.setInstanceFollowRedirects(false);c.setConnectTimeout(5000);c.setReadTimeout(5000);
            c.setRequestProperty("Accept-Encoding","identity");
            c.setRequestProperty("User-Agent","GBA2APK-Maker (https://github.com/Leonisaurov/GBA2APK)");
            if(c.getResponseCode()!=200||c.getContentLengthLong()>MAX_DAT)throw new IOException("Índice de ediciones no disponible");
            String encoding=c.getContentEncoding();
            if(encoding!=null&&!encoding.equalsIgnoreCase("identity"))throw new IOException("Codificación de catálogo no admitida");
            try(InputStream in=c.getInputStream();ByteArrayOutputStream data=new ByteArrayOutputStream()){
                final long deadline=System.nanoTime()+12_000_000_000L;
                byte[] b=new byte[8192];
                for(int n;(n=in.read(b))!=-1;){
                    if(n==0||data.size()>MAX_DAT-n||System.nanoTime()>deadline||Thread.currentThread().isInterrupted())
                        throw new IOException("Índice de ediciones demasiado grande o lento");
                    data.write(b,0,n);
                }
                return data.toByteArray();
            }
        }finally{c.disconnect();}
    }
    private static void store(File file,byte[] data){
        File temporary=null;
        try{
            temporary=File.createTempFile("gba-edition-", ".tmp",file.getParentFile());
            try(FileOutputStream out=new FileOutputStream(temporary)){
                out.write(data);
                out.getFD().sync();
            }
            java.nio.file.Files.move(temporary.toPath(),file.toPath(),
                java.nio.file.StandardCopyOption.ATOMIC_MOVE,java.nio.file.StandardCopyOption.REPLACE_EXISTING);
        }catch(IOException ignored){ /* Cache is an optimization, not a condition of lookup. */ }
        finally{if(temporary!=null&&temporary.exists())temporary.delete();}
    }
    static Identity identifyLocally(File rom)throws IOException{
        if(rom==null||rom.length()<0xc0||rom.length()>MAX_ROM)return null;
        CRC32 crc=new CRC32();
        MessageDigest sha;
        try{sha=MessageDigest.getInstance("SHA-1");}catch(java.security.NoSuchAlgorithmException impossible){throw new IOException(impossible);}
        long size=0;
        byte[] header=new byte[0xc0],b=new byte[8192];
        try(InputStream input=new FileInputStream(rom)){
            for(int n;(n=input.read(b))!=-1;){
                if(n==0||size+n>MAX_ROM||Thread.currentThread().isInterrupted())throw new IOException("ROM no válida");
                if(size<header.length)System.arraycopy(b,0,header,(int)size,Math.min(n,header.length-(int)size));
                crc.update(b,0,n);sha.update(b,0,n);size+=n;
            }
        }
        if(size<header.length||header[0xb2]!=(byte)0x96)return null;
        String code=new String(header,0xac,4,StandardCharsets.US_ASCII);
        if(!code.matches("[A-Z0-9]{4}"))return null;
        StringBuilder hash=new StringBuilder(40);
        for(byte b0:sha.digest())hash.append(String.format(Locale.ROOT,"%02X",b0&255));
        return new Identity(code,hash.toString(),crc.getValue(),size);
    }
    static String match(byte[] dat,Identity id)throws IOException{
        if(dat==null||dat.length>MAX_DAT)throw new IOException("Índice de ediciones inválido");
        String found=null;boolean anyRow=false;
        try(BufferedReader in=new BufferedReader(new InputStreamReader(new ByteArrayInputStream(dat),StandardCharsets.UTF_8.newDecoder()))){
            if(!"clrmamepro (".equals(in.readLine()))throw new IOException("Formato de índice no admitido");
            boolean game=false;
            for(String raw;(raw=in.readLine())!=null;){
                if(raw.length()>4096)throw new IOException("Fila de catálogo inválida");
                String line=raw.trim();
                if("game (".equals(line)){game=true;continue;}
                if(")".equals(line)){game=false;continue;}
                if(!game||!line.startsWith("rom ("))continue;
                Matcher m=ROW.matcher(line);
                if(!m.matches())continue;
                anyRow=true;
                if(!id.sha1.equals(m.group(4))||!id.code.equals(m.group(5))
                    ||Long.parseLong(m.group(2))!=id.size||Long.parseLong(m.group(3),16)!=id.crc)continue;
                String name=m.group(1);
                if(name.length()>160||name.contains("/")||name.contains("\\")||name.matches("(?s).*[\\p{Cc}\\p{Cf}].*"))
                    throw new IOException("Nombre de edición no válido");
                if(found!=null&&!found.equals(name))throw new IOException("Edición ambigua");
                found=name;
            }
        }
        if(!anyRow)throw new IOException("No hay ediciones reconocibles en el catálogo");
        return found;
    }
    private CatalogRomEdition(){}
}
