package com.gitsnup.mgbaandroid;

import java.io.*;
import java.nio.ByteBuffer;
import java.nio.charset.*;
import java.util.*;
import java.util.regex.*;

/** Local ROM metadata and general cheat collection parsing. */
final class CheatCatalog {
    static final int MAX_BYTES=256*1024;
    static final String SOURCE="https://github.com/libretro/libretro-database";
    static final String US="a9dec84dfe7f62ab2220bafaef7479da0929d066ece16a6885f6226db19085af";
    static final String ES="e32c82bd10f174cf4019123b36f3ef7729105fb6634d9aa6b61413ee5101a55e";
    private static final int LIBRETRO_INDEX_LIMIT=1024;
    private static final Pattern LIBRETRO=Pattern.compile("(?m)^[ \t]*cheats[ \t]*=");
    private static final Pattern FIELD=Pattern.compile("cheat([0-9]{1,4})_(desc|code)\\s*=\\s*\"([^\"]*)\"\\s*");
    private static final Pattern DECLARED=Pattern.compile("cheats[ \t]*=[ \t]*([0-9]{1,4})");
    private static final Pattern INDEXED=Pattern.compile("cheat([0-9]{1,4})_(?:desc|code)[ \t]*=.*");
    static final class ParseReport {
        final int declared,total,invalidFields,badSyntax,overLimit;
        final List<Entry> rows;
        ParseReport(int declared,int total,int invalidFields,int badSyntax,int overLimit,List<Entry> rows){
            this.declared=declared;this.total=total;this.invalidFields=invalidFields;this.badSyntax=badSyntax;this.overLimit=overLimit;
            this.rows=Collections.unmodifiableList(new ArrayList<>(rows));
        }
        int notParsed(){return invalidFields+badSyntax+overLimit;}
        static ParseReport empty(){return new ParseReport(-1,0,0,0,0,Collections.emptyList());}
    }
    static final class Entry {
        final String name,codes,source;
        final int format;
        Entry(String name,int format,String codes){this(name,format,codes,"");}
        Entry(String name,int format,String codes,String source){this.name=name;this.format=format;this.codes=codes;this.source=source;}
    }
    // Offers may share instructions but still carry distinct labels or sources.
    static List<String> offerKey(Entry row){
        return Arrays.asList(Integer.toString(row.format),row.codes,row.source,row.name);
    }
    static String identity(CheatIndex.Cart cart){
        CheatIndex.Edition edition=CheatIndex.installed(cart);
        if(edition!=null)return edition.title+" · "+edition.code+" · "+edition.language;
        if(cart!=null&&cart.code.matches("[A-Z0-9]{4}"))
            return "Cabecera "+cart.code+" · rev. "+cart.rev+" · edición no verificada";
        return "ROM sin edición verificada";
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
        // RetroArch exports can also use leading # comments.
        String first=s.trim();
        if((first.startsWith("#")||first.startsWith("!"))&&!LIBRETRO.matcher(s).find())
            return readMgba(s,format);
        return parseLibretro(s,format).rows;
    }
    static List<Entry> readLibretro(InputStream in,int format)throws IOException{
        return parseLibretro(in,format).rows;
    }
    static ParseReport parseLibretro(InputStream in,int format)throws IOException{
        String s=StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(readBytes(in))).toString();
        if(s.startsWith("\uFEFF"))s=s.substring(1);
        Matcher headers=LIBRETRO.matcher(s);
        if(!headers.find()||headers.find())throw new IOException("Cabecera de colección Libretro inválida");
        ParseReport report=parseLibretro(s,format);
        if(report.declared<0)throw new IOException("Cantidad de trucos Libretro inválida");
        return report;
    }
    private static ParseReport parseLibretro(String s,int format){
        Map<Integer,String> names=new TreeMap<>(),codes=new TreeMap<>();
        Set<Integer> bad=new HashSet<>();
        Set<Integer> indexed=new TreeSet<>();int declared=-1;
        for(String line:s.split("\r\n|\n|\r")){
            line=line.trim();
            Matcher header=DECLARED.matcher(line);
            if(header.matches()){
                if(declared==-1)declared=Integer.parseInt(header.group(1));else declared=-2;
            }
            Matcher found=INDEXED.matcher(line);
            if(!found.matches())continue;
            int i=Integer.parseInt(found.group(1));
            indexed.add(i);
            if(i>=LIBRETRO_INDEX_LIMIT)continue;
            Matcher m=FIELD.matcher(line);
            // Do not revive a valid value when another declaration of the
            // same row is malformed, including equivalent padded indices.
            if(!m.matches()){bad.add(i);continue;}
            Map<Integer,String> out="desc".equals(m.group(2))?names:codes;
            if(out.put(i,m.group(3))!=null)bad.add(i);
        }
        ArrayList<Entry> result=new ArrayList<>();
        int invalid=0,syntax=0,limited=0;
        for(int i:indexed){
            if(i>=LIBRETRO_INDEX_LIMIT){limited++;continue;}
            String title=names.getOrDefault(i,"").trim();
            String raw=codes.get(i);
            if(bad.contains(i)||title.length()<1||title.length()>60||title.matches("(?s).*[\\p{Cc}\\p{Cf}].*")
                ||raw==null||raw.length()>8192){invalid++;continue;}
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
            if(normalized==null)syntax++;
            else if(result.size()==128)limited++;
            else result.add(new Entry(title,format,normalized));
        }
        return new ParseReport(declared,indexed.size(),invalid,syntax,limited,result);
    }
    // Native mGBA export: # name, optional !disabled/!reset, and explicit
    // GameShark/Action Replay directives. Only the normal disabled-validation
    // path may turn one of these entries into a saved group.
    private static List<Entry> readMgba(String s,int fallback){
        List<Entry> out=new ArrayList<>();
        String title=null;
        StringBuilder codes=new StringBuilder();
        int next=fallback,current=fallback;
        boolean invalid=false,blocked=false,after=false;
        for(String raw:s.split("\r\n|\n|\r")){
            String line=raw.trim();
            if(line.isEmpty())continue;
            if(line.startsWith("#")){
                appendMgba(out,title,codes,current,invalid);
                if(out.size()==128)return out;
                title=line.substring(1).trim();codes.setLength(0);
                current=next;invalid=blocked;after=false;
            }else if(line.startsWith("!")){
                String directive=line.substring(1).trim().toLowerCase(Locale.ROOT);
                after=true;
                switch(directive){
                    case "disabled":break; // Always off in Maker, regardless of the file.
                    case "reset":next=fallback;blocked=false;break;
                    case "gsav1":next=1;break;
                    case "gsav1 raw":next=2;break;
                    case "parv3":next=3;break;
                    case "parv3 raw":next=4;break;
                    default:blocked=true;
                }
            }else if(title==null||after||line.length()>128||codes.length()>8192-line.length()-1){
                invalid=true;
            }else{
                if(codes.length()>0)codes.append('\n');
                codes.append(line);
            }
        }
        appendMgba(out,title,codes,current,invalid);
        return out;
    }
    private static void appendMgba(List<Entry> out,String title,StringBuilder lines,int format,boolean invalid){
        if(invalid||title==null||title.isEmpty()||title.length()>60||
            title.matches("(?s).*[\\p{Cc}\\p{Cf}].*"))return;
        String fixed=CheatInput.normalize(format,lines.toString());
        if(fixed!=null)out.add(new Entry(title,format,fixed,"mGBA · edición no acreditada por el archivo"));
    }
    private CheatCatalog(){}
}
