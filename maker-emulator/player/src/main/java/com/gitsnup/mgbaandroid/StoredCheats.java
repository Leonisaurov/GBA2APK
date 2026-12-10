package com.gitsnup.mgbaandroid;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;

/** Persistent library of saved codes, deliberately independent of mGBA's live slots. */
final class StoredCheats {
    static final int MAX_BYTES=4*1024*1024;
    private static final int MAGIC=0x47424331;
    static final class Entry {
        final long id;
        final int format;
        final String name,codes,source;
        Entry(long id,int format,String name,String codes,String source){
            this.id=id;this.format=format;this.name=name;this.codes=codes;this.source=source;
        }
    }
    private final LinkedHashMap<Long,Entry> records=new LinkedHashMap<>();
    private final Map<String,Long> byCode=new HashMap<>();
    private long nextId=1;
    private int bytes=16;

    List<Entry> entries(){return new ArrayList<>(records.values());}
    Entry get(long id){return records.get(id);}
    Entry find(int format,String codes){
        Long id=byCode.get(key(format,codes));
        return id==null?null:records.get(id);
    }
    Entry add(int format,String name,String codes,String source)throws IOException{
        Entry existing=find(format,codes);
        if(existing!=null)return existing;
        if(nextId==Long.MAX_VALUE)throw new IOException("Catálogo lleno");
        Entry e=validated(nextId,format,name,codes,source);
        append(e);
        nextId++;
        return e;
    }
    Entry edit(long id,int format,String name,String codes,String source)throws IOException{
        Entry previous=get(id);
        if(previous==null)throw new IOException("El truco ya no está en la biblioteca");
        Entry duplicate=find(format,codes);
        if(duplicate!=null&&duplicate.id!=id)throw new IOException("Ya guardaste ese código");
        Entry e=validated(id,format,name,codes,source);
        int price=weight(e)-weight(previous);
        if(bytes>MAX_BYTES-price)throw new IOException("La biblioteca alcanzó su límite de almacenamiento");
        records.put(id,e);
        byCode.remove(key(previous.format,previous.codes));
        byCode.put(key(e.format,e.codes),id);
        bytes+=price;
        return e;
    }
    void remove(long id){
        Entry e=records.remove(id);
        if(e==null)return;
        byCode.remove(key(e.format,e.codes));
        bytes-=weight(e);
    }
    private void append(Entry e)throws IOException{
        int price=weight(e);
        if(bytes>MAX_BYTES-price)throw new IOException("La biblioteca alcanzó su límite de almacenamiento");
        if(records.containsKey(e.id)||find(e.format,e.codes)!=null)throw new IOException("Truco duplicado");
        records.put(e.id,e);
        byCode.put(key(e.format,e.codes),e.id);
        bytes+=price;
    }
    private static Entry validated(long id,int format,String name,String codes,String source)throws IOException{
        if(id<=0||format<0||format>5||name==null||name.trim().isEmpty()||name.length()>512
           ||codes==null||codes.isEmpty()||codes.length()>8192||source==null||source.length()>1024)
            throw new IOException("Truco guardado inválido");
        String normalized=CheatInput.normalize(format,codes);
        if(normalized==null||!normalized.equals(codes))throw new IOException("Formato de truco no admitido");
        return new Entry(id,format,name,codes,source);
    }
    private static String key(int format,String codes){return format+":"+codes;}
    private static int weight(Entry e){
        return 24+e.name.getBytes(StandardCharsets.UTF_8).length+e.codes.getBytes(StandardCharsets.UTF_8).length
            +e.source.getBytes(StandardCharsets.UTF_8).length;
    }
    private static void write(DataOutputStream out,String s)throws IOException{
        byte[] b=s.getBytes(StandardCharsets.UTF_8);
        out.writeInt(b.length);out.write(b);
    }
    private static String read(DataInputStream in,int max)throws IOException{
        int n=in.readInt();
        if(n<0||n>max||n>in.available())throw new IOException("Registro de truco truncado");
        byte[] b=new byte[n];in.readFully(b);
        return StandardCharsets.UTF_8.newDecoder().decode(java.nio.ByteBuffer.wrap(b)).toString();
    }
    String encode()throws IOException{
        ByteArrayOutputStream bytes=new ByteArrayOutputStream(this.bytes);
        try(DataOutputStream out=new DataOutputStream(bytes)){
            out.writeInt(MAGIC);out.writeLong(nextId);out.writeInt(records.size());
            for(Entry e:records.values()){
                out.writeLong(e.id);out.writeInt(e.format);write(out,e.name);write(out,e.codes);write(out,e.source);
            }
        }
        return Base64.getEncoder().encodeToString(bytes.toByteArray());
    }
    static StoredCheats decode(String value)throws IOException{
        StoredCheats library=new StoredCheats();
        if(value==null||value.isEmpty())return library;
        if(value.length()>(MAX_BYTES+2L)/3*4)throw new IOException("Biblioteca de trucos demasiado grande");
        final byte[] raw;
        try{raw=Base64.getDecoder().decode(value);}catch(IllegalArgumentException bad){throw new IOException("Biblioteca de trucos inválida",bad);}
        if(raw.length>MAX_BYTES)throw new IOException("Biblioteca de trucos demasiado grande");
        try(DataInputStream in=new DataInputStream(new ByteArrayInputStream(raw))){
            if(in.readInt()!=MAGIC)throw new IOException("Versión de biblioteca no admitida");
            long next=in.readLong();
            int n=in.readInt();
            if(next<1||n<0||n>in.available()/24)throw new IOException("Cabecera de biblioteca inválida");
            for(int i=0;i<n;i++){
                long id=in.readLong();
                int format=in.readInt();
                Entry e=validated(id,format,read(in,2048),read(in,32768),read(in,4096));
                if(id>=next)throw new IOException("Identificador de biblioteca inválido");
                library.append(e);
            }
            if(in.read()!=-1)throw new IOException("Datos sobrantes en la biblioteca");
            library.nextId=next;
            return library;
        }
    }
}
