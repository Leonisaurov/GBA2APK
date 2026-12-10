package com.gitsnup.mgbaandroid;

import java.io.*;
import java.nio.ByteBuffer;
import java.nio.charset.*;
import java.util.*;
import java.util.regex.*;

/** Local ROM identification and an intentionally small, reviewed cheat list. */
final class CheatCatalog {
    static final int MAX_BYTES=256*1024;
    static final String SOURCE="https://github.com/libretro/libretro-database";
    static final String US="a9dec84dfe7f62ab2220bafaef7479da0929d066ece16a6885f6226db19085af";
    static final String ES="e32c82bd10f174cf4019123b36f3ef7729105fb6634d9aa6b61413ee5101a55e";
    private static final Pattern FIELD=Pattern.compile("cheat([0-9]{1,4})_(desc|code)\\s*=\\s*\"([^\"]*)\"\\s*");
    static final class Entry {
        final String name,codes,source;
        final int format;
        Entry(String name,int format,String codes){this(name,format,codes,"");}
        Entry(String name,int format,String codes,String source){this.name=name;this.format=format;this.codes=codes;this.source=source;}
    }
    static String identify(File cart,String sha)throws IOException{
        try(RandomAccessFile file=new RandomAccessFile(cart,"r")){
            if(file.length()<192)return "Otra ROM";
            file.seek(0xac);byte[] code=new byte[4];file.readFully(code);
            file.seek(0xbc);int rev=file.readUnsignedByte();
            return identify(new String(code,StandardCharsets.US_ASCII),rev,file.length(),sha);
        }
    }
    static String identify(String game,int rev,long size,String sha){
        if(rev==0 && size==16777216){
            if("BPEE".equals(game)&&US.equals(sha))return "Pokémon Esmeralda (edición inglesa)";
            if("BPES".equals(game)&&ES.equals(sha))return "Pokémon Edición Esmeralda (España)";
        }
        return "ROM sin catálogo verificado";
    }
    static List<Entry> suggested(String identity){
        if(!"Pokémon Esmeralda (edición inglesa)".equals(identity))return Collections.emptyList();
        return Arrays.asList(new Entry("Desactivar los encuentros aleatorios",0,"320375D4 0000"),
            new Entry("Detener el contador de pasos del Safari",0,"8203A04E 0258"));
    }
    static byte[] readBytes(InputStream in)throws IOException{
        if(in==null)throw new IOException("No se pudo abrir el archivo");
        ByteArrayOutputStream data=new ByteArrayOutputStream();
        byte[] buf=new byte[4096];int n;
        while((n=in.read(buf))!=-1){
            if(n==0){int b=in.read();if(b==-1)break;buf[0]=(byte)b;n=1;}
            if(data.size()>MAX_BYTES-n)throw new IOException("Archivo demasiado grande");
            data.write(buf,0,n);
        }
        return data.toByteArray();
    }
    static List<Entry> read(InputStream in,int format)throws IOException{
        String s=StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
            .onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(readBytes(in))).toString();
        if(s.startsWith("\uFEFF"))s=s.substring(1);
        Map<Integer,String> names=new TreeMap<>(),codes=new TreeMap<>();
        Set<Integer> bad=new HashSet<>();
        for(String line:s.split("\r\n|\n|\r")){
            Matcher m=FIELD.matcher(line.trim());
            if(!m.matches())continue;
            int i=Integer.parseInt(m.group(1));
            if(i>=1024)continue;
            Map<Integer,String> out="desc".equals(m.group(2))?names:codes;
            if(out.put(i,m.group(3))!=null)bad.add(i);
        }
        ArrayList<Entry> result=new ArrayList<>();
        for(Map.Entry<Integer,String> row:names.entrySet()){
            int i=row.getKey();String title=row.getValue().trim();
            if(bad.contains(i)||title.length()<1||title.length()>60||title.matches("(?s).*[\\p{Cc}\\p{Cf}].*"))continue;
            String raw=codes.get(i);if(raw==null||raw.length()>8192)continue;
            // Libretro files can use plus between address/value or between
            // whole instructions. A format is chosen by the user, never guessed.
            String digits=raw.replace('+',' ').trim(),normalized=CheatInput.normalize(format,digits);
            if(normalized==null && format!=5){
                String[] fields=digits.isEmpty()?new String[0]:digits.split("[ \\t]+");
                StringBuilder lines=new StringBuilder();boolean valid=true;
                int pair=1;
                for(int k=0;k<fields.length;){
                    String field=fields[k++];
                    if(field.length()==8){
                        if(k==fields.length){valid=false;break;}
                        field+=" "+fields[k++];
                    }
                    if(pair++>64||CheatInput.normalize(format,field)==null){valid=false;break;}
                    if(lines.length()>0)lines.append('\n');lines.append(field);
                }
                if(valid)normalized=CheatInput.normalize(format,lines.toString());
            }else if(normalized==null)normalized=CheatInput.normalize(format,raw.replace('+','\n'));
            if(normalized!=null)result.add(new Entry(title,format,normalized));
            if(result.size()==128)break;
        }
        return result;
    }
    private CheatCatalog(){}
}
