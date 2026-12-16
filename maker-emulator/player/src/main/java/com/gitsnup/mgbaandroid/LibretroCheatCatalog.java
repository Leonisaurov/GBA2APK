package com.gitsnup.mgbaandroid;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.regex.*;
import javax.net.ssl.HttpsURLConnection;

/** Pinned No-Intro identity + exact, explicitly tagged Libretro CodeBreaker files. */
final class LibretroCheatCatalog {
    static final String REF="https://api.github.com/repos/libretro/libretro-database/git/ref/heads/master";
    private static final String BASE="https://raw.githubusercontent.com/libretro/libretro-database/";
    private static final String GBA="Nintendo%20-%20Game%20Boy%20Advance";
    static final int REF_LIMIT=8192;
    private static final Pattern REF_SHA=Pattern.compile("\"object\"\\s*:\\s*\\{[^{}]*?\"sha\"\\s*:\\s*\"([0-9a-f]{40})\"");
    static String dat(String revision){return BASE+revision+"/metadat/no-intro/"+GBA+".dat";}
    static final int DAT_LIMIT=2*1024*1024;
    private static final Pattern ROM=Pattern.compile("rom \\( name \"([^\"\\p{Cntrl}]+)\\.gba\" size ([0-9]{3,8}) crc ([A-F0-9]{8}) md5 [A-F0-9]{32} sha1 ([A-F0-9]{40}) serial \"([A-Z0-9]{4})\" \\)");
    static final class Match {
        final String edition,revision,artifact;
        final List<CheatCatalog.Entry> rows;
        final CheatCatalog.ParseReport report;
        Match(String edition,String revision,String artifact,List<CheatCatalog.Entry> rows,CheatCatalog.ParseReport report){
            this.edition=edition;this.revision=revision;this.artifact=artifact;this.rows=Collections.unmodifiableList(new ArrayList<>(rows));this.report=report;
        }
    }
    interface Source { byte[] get(String address,int bound)throws IOException; }
    static Match lookup(CheatIndex.Cart cart,Source source)throws IOException{
        if(cart==null||cart.sha1==null||!cart.sha1.matches("[A-F0-9]{40}"))return new Match(null,null,null,Collections.emptyList(),CheatCatalog.ParseReport.empty());
        String revision=sourceRevision(source.get(REF,REF_LIMIT));
        return lookupAt(cart,revision,source);
    }
    static Match lookupAt(CheatIndex.Cart cart,String revision,Source source)throws IOException{
        byte[] dat=source.get(dat(revision),DAT_LIMIT);
        if(dat==null)throw new IOException("Índice Libretro no disponible");
        String name=identify(dat,cart);
        if(name==null)return new Match(null,revision,null,Collections.emptyList(),CheatCatalog.ParseReport.empty());
        // No title guesses, revision fallback, generic labels, or region substitutions.
        for(String suffix:new String[]{" (Code Breaker).cht"," (CodeBreaker).cht"," (Codebreaker).cht"}){
            String filename=URLEncoder.encode(name+suffix,"UTF-8").replace("+","%20");
            String artifact=BASE+revision+"/cht/"+GBA+"/"+filename;
            byte[] file=source.get(artifact,CheatCatalog.MAX_BYTES);
            if(file!=null){
                return fromArtifact(name,revision,artifact,file);
            }
        }
        return new Match(name,revision,null,Collections.emptyList(),CheatCatalog.ParseReport.empty());
    }
    static Match fromArtifact(String edition,String revision,String artifact,byte[] file)throws IOException{
        if(file==null)return new Match(edition,revision,null,Collections.emptyList(),CheatCatalog.ParseReport.empty());
        List<CheatCatalog.Entry> entries=new ArrayList<>();
        CheatCatalog.ParseReport report=CheatCatalog.parseLibretro(new ByteArrayInputStream(file),0);
        // Count all observed row indices, even unsupported or invalid ones.
        // A valid header with missing rows can be a partial response; it
        // cannot authoritatively replace an already verified snapshot.
        if(report.total<report.declared)throw new IOException("Colección Libretro incompleta");
        for(CheatCatalog.Entry row:report.rows)
            entries.add(new CheatCatalog.Entry(row.name,row.format,row.codes,"Libretro · "+edition));
        return new Match(edition,revision,artifact,entries,report);
    }
    static final class HttpResult {
        final int status;final String etag;final byte[] data;
        HttpResult(int status,String etag,byte[] data){this.status=status;this.etag=etag;this.data=data;}
    }
    interface Transport { HttpResult get(String address,int bound,String etag)throws IOException; }
    static String sourceRevision(byte[] reply)throws IOException{
        if(reply==null || reply.length>REF_LIMIT)throw new IOException("Referencia Libretro no disponible");
        Matcher m=REF_SHA.matcher(new String(reply,StandardCharsets.UTF_8));
        if(!m.find())throw new IOException("Referencia Libretro inválida");
        String value=m.group(1);
        if(m.find())throw new IOException("Referencia Libretro ambigua");
        return value;
    }
    static String identify(byte[] dat,CheatIndex.Cart cart)throws IOException{
        if(dat.length>DAT_LIMIT)throw new IOException("Índice demasiado grande");
        String selected=null;
        try(BufferedReader in=new BufferedReader(new InputStreamReader(new ByteArrayInputStream(dat),
            StandardCharsets.UTF_8.newDecoder()))){
            String first=in.readLine();
            if(!"clrmamepro (".equals(first))throw new IOException("Índice Libretro inválido");
            boolean header=true,body=false,closedGame=false;int lines=1;
            for(String raw;(raw=in.readLine())!=null;){
                if(++lines>100000||raw.length()>4096)throw new IOException("Índice inválido");
                String line=raw.trim();
                if(line.equals("game (")){
                    if(header||body)throw new IOException("Bloque inesperado en el índice Libretro");
                    body=true;continue;
                }
                if(line.equals(")")){
                    if(header)header=false;
                    else if(body){body=false;closedGame=true;}
                    else throw new IOException("Cierre inesperado en el índice Libretro");
                    continue;
                }
                if(!body||!line.startsWith("rom ("))continue;
                Matcher m=ROM.matcher(line);
                if(!m.matches()||!m.group(4).equals(cart.sha1)||!m.group(5).equals(cart.code)
                    ||Integer.parseInt(m.group(2))!=cart.size||Long.parseLong(m.group(3),16)!=cart.crc)continue;
                String candidate=m.group(1);
                if(candidate.length()>180||candidate.contains("/")||candidate.contains("\\")||
                    candidate.matches("(?s).*[\\p{Cc}\\p{Cf}].*"))throw new IOException("Título de índice inválido");
                if(selected!=null&&!selected.equals(candidate))throw new IOException("Edición ambigua");
                selected=candidate;
            }
            // A partial response can have a good header and valid earlier
            // entries, but it cannot establish that an edition is absent.
            if(header||body||!closedGame)throw new IOException("Índice Libretro incompleto");
        }
        return selected;
    }
    static byte[] get(String address,int bound)throws IOException{
        return getConditional(address,bound,null).data;
    }
    static HttpResult getConditional(String address,int bound,String etag)throws IOException{
        HttpsURLConnection c=(HttpsURLConnection)new URL(address).openConnection();
        try{
            c.setInstanceFollowRedirects(false);c.setUseCaches(false);c.setConnectTimeout(5000);c.setReadTimeout(5000);
            c.setRequestProperty("Accept-Encoding","identity");
            c.setRequestProperty("User-Agent","GBA2APK-Maker (https://github.com/Leonisaurov/GBA2APK)");
            if(etag!=null)c.setRequestProperty("If-None-Match",etag);
            int response=c.getResponseCode();
            String returnedTag=c.getHeaderField("ETag");
            if(response==304&&etag!=null)return new HttpResult(304,returnedTag,null);
            if(response==404)return new HttpResult(404,returnedTag,null);
            if(response!=200)throw new IOException("Fuente no disponible");
            String encoding=c.getContentEncoding();
            if(encoding!=null&&!encoding.equalsIgnoreCase("identity"))throw new IOException("Codificación no admitida");
            long size=c.getContentLengthLong();
            if(size>bound)throw new IOException("Archivo demasiado grande");
            long start=System.nanoTime();
            try(InputStream in=c.getInputStream();ByteArrayOutputStream out=new ByteArrayOutputStream()){
                byte[] b=new byte[8192];
                for(int n;(n=in.read(b))!=-1;){
                    if(System.nanoTime()-start>15_000_000_000L||n==0||n>bound-out.size())
                        throw new IOException("Descarga demasiado lenta o grande");
                    out.write(b,0,n);
                }
                if(size>=0&&size!=out.size())throw new IOException("Descarga incompleta");
                return new HttpResult(200,returnedTag,out.toByteArray());
            }
        }finally{c.disconnect();}
    }
    private LibretroCheatCatalog(){}
}
