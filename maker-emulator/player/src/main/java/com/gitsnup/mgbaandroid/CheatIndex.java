package com.gitsnup.mgbaandroid;

import java.io.*;
import java.nio.charset.*;
import java.text.Normalizer;
import java.util.*;

/** Versioned built-in edition index and offline, cartridge-bound catalog contributions. */
final class CheatIndex {
    static final String DIRECTORY="https://gamehacking.org/system/gba";
    static final String MAGIC="GBA2APK-CHEATS-1";
    static final class Edition {
        final String title,code,language,sha,source,aliases;
        final int revision;
        final long size;
        Edition(String title,String code,String language,int revision,long size,String sha,String source,String aliases){
            this.title=title;this.code=code;this.language=language;this.revision=revision;this.size=size;
            this.sha=sha;this.source=source;this.aliases=aliases;
        }
        boolean matches(Cart c){
            return c!=null&&sha!=null&&code.equals(c.code)&&revision==c.rev&&size==c.size&&sha.equals(c.sha);
        }
    }
    static final class Cart {
        final String code,sha,sha1;
        final long crc;
        final int rev;
        final long size;
        Cart(String code,int rev,long size,String sha){
            this(code,rev,size,sha,null,-1);
        }
        Cart(String code,int rev,long size,String sha,String sha1,long crc){
            this.code=code;this.rev=rev;this.size=size;this.sha=sha;this.sha1=sha1;this.crc=crc;
        }
        static Cart read(File cart,String sha)throws IOException{
            try(RandomAccessFile file=new RandomAccessFile(cart,"r")){
                if(file.length()<192)return null;
                file.seek(0xac);byte[] code=new byte[4];file.readFully(code);
                file.seek(0xbc);int rev=file.readUnsignedByte();
                return new Cart(new String(code,StandardCharsets.US_ASCII),rev,file.length(),sha);
            }
        }
    }
    private static final List<Edition> EDITIONS=Arrays.asList(
        new Edition("Pokémon Emerald","BPEE","Inglés",0,16777216,CheatCatalog.US,
            "https://gamehacking.org/game/5630","pokemon esmeralda ingles english usa europe"),
        new Edition("Pokémon Edición Esmeralda","BPES","Español",0,16777216,CheatCatalog.ES,
            "https://gamehacking.org/game/5623","pokemon emerald espanol spanish espana spain"),
        new Edition("Pokémon Version Émeraude","BPEF","Francés",0,16777216,
            "e79b40e6189550b4870b06918a5c59e04d3a2e1d7c92718aeda92181201f51e4",
            "https://gamehacking.org/game/5647","pokemon emerald esmeralda france french francais"),
        new Edition("Pocket Monsters Emerald","BPEJ","Japonés",0,16777216,
            "33f5610b9186b4add09fef68895deb00f552b997b3d133b5a961e5123506343c",
            "https://gamehacking.org/game/5611","pokemon esmeralda japan japon japanese"),
        // Discovery only: the inspected board records do not include a
        // SHA-256 for these entries. Never claim an exact match for them.
        new Edition("Pokémon Smaragd-Edition","BPED","Alemán",0,16777216,null,
            "https://gamehacking.org/game/5646","pokemon emerald esmeralda alemania deutsch germany"),
        new Edition("Pokémon Versione Smeraldo","BPEI","Italiano",0,16777216,null,
            "https://gamehacking.org/game/5657","pokemon emerald esmeralda italia italy")
    );

    static Edition installed(Cart cart){
        for(Edition e:EDITIONS)if(e.matches(cart))return e;
        return null;
    }
    static List<Edition> find(String query){
        String q=normalized(query);
        ArrayList<Edition> out=new ArrayList<>();
        for(Edition e:EDITIONS){
            String hay=normalized(e.title+" "+e.code+" "+e.language+" "+e.aliases);
            Set<String> tokens=new HashSet<>(Arrays.asList(hay.split(" ")));
            boolean fits=true;
            for(String token:q.split(" ")){
                if(token.isEmpty())continue;
                boolean prefix=false;
                for(String have:tokens)if(have.startsWith(token)){prefix=true;break;}
                if(!prefix){fits=false;break;}
            }
            if(fits)out.add(e);
        }
        return out;
    }
    private static String normalized(String text){
        String clipped=text==null?"":text.substring(0,Math.min(120,text.length()));
        return Normalizer.normalize(clipped,Normalizer.Form.NFD).replaceAll("\\p{M}+","")
            .toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+"," ").trim();
    }

    static List<CheatCatalog.Entry> contribution(InputStream in,Cart cart)throws IOException{
        BufferedReader reader=new BufferedReader(new InputStreamReader(new ByteArrayInputStream(CheatCatalog.readBytes(in)),
            StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT)));
        String first=reader.readLine();
        if(first!=null&&first.startsWith("\uFEFF"))first=first.substring(1);
        if(!MAGIC.equals(first))throw new IOException("Formato de catálogo no reconocido");
        ArrayList<CheatCatalog.Entry> out=new ArrayList<>();
        Set<List<String>> seen=new HashSet<>();String line;
        for(int n=0;(line=reader.readLine())!=null;){
            if(++n>1024)throw new IOException("Demasiadas filas");
            if(line.isEmpty()||line.startsWith("#"))continue;
            String[] f=line.split("\t",-1);
            if(f.length!=8||!f[0].matches("[A-Z0-9]{4}")||!f[1].matches("[0-9]{1,3}")
                ||!f[2].matches("[0-9]{3,8}")||!f[3].matches("[a-f0-9]{64}")
                ||!f[4].matches("[0-5]")||!printable(f[5],60)||!printable(f[7],160))
                throw new IOException("Fila de catálogo inválida");
            int rev=Integer.parseInt(f[1]),size=Integer.parseInt(f[2]),format=f[4].charAt(0)-'0';
            if(rev>255||size<192||size>32*1024*1024)throw new IOException("Identidad de ROM no válida");
            String code=CheatInput.normalize(format,f[6].replace('|','\n'));
            if(code==null)throw new IOException("Código inválido");
            if(cart!=null&&f[0].equals(cart.code)&&rev==cart.rev&&size==cart.size&&f[3].equals(cart.sha)){
                CheatCatalog.Entry offer=new CheatCatalog.Entry(f[5],format,code,
                    "Archivo local · "+f[7]+" · "+cart.code+" · rev. "+cart.rev);
                if(seen.add(CheatCatalog.offerKey(offer)))out.add(offer);
            }
            if(out.size()>128)throw new IOException("Demasiados resultados para este cartucho");
        }
        return out;
    }
    private static boolean printable(String s,int max){
        return !s.trim().isEmpty()&&s.length()<=max&&!s.matches("(?s).*[\\p{Cc}\\p{Cf}].*");
    }
    private CheatIndex(){}
}
