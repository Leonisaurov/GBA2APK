package com.gitsnup.mgbaandroid;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
public final class CheatCatalogTest {
    private static void require(boolean yes){if(!yes)throw new AssertionError();}
    private static List<CheatCatalog.Entry> read(String f,int format)throws IOException{
        return CheatCatalog.read(new ByteArrayInputStream(f.getBytes(StandardCharsets.UTF_8)),format);
    }
    public static void main(String[] args)throws IOException{
        final long size=16777216;
        CheatIndex.Cart us=new CheatIndex.Cart("BPEE",0,size,CheatCatalog.US);
        CheatIndex.Cart es=new CheatIndex.Cart("BPES",0,size,CheatCatalog.ES);
        require(CheatCatalog.identity(us).equals("Pokémon Emerald · BPEE · Inglés"));
        require(CheatCatalog.identity(es).equals("Pokémon Edición Esmeralda · BPES · Español"));
        for(CheatIndex.Cart wrong : new CheatIndex.Cart[]{
            new CheatIndex.Cart("BPES",0,size,CheatCatalog.US), new CheatIndex.Cart("BPEE",1,size,CheatCatalog.US),
            new CheatIndex.Cart("BPEE",0,size+1,CheatCatalog.US), new CheatIndex.Cart("BPEE",0,size,"00"+CheatCatalog.US)}) {
            require(CheatCatalog.identity(wrong).contains("no verificada"));
        }
        String text="\ufeffcheats = 2\r\ncheat0_desc = \"Encuentros\"\r\ncheat0_code = \"3203F000+0000+8203F002+1234\"\ncheat0_enable = true\n"
            +"cheat1_desc = \"Ejemplo 2\"\ncheat1_code = \"8203F004 5678\"\n";
        List<CheatCatalog.Entry> parsed=read(text,0);
        require(parsed.size()==2 && parsed.get(0).codes.equals("3203F000 0000\n8203F002 1234"));
        require(read(text,3).isEmpty()); // no mislabeling CodeBreaker as Action Replay
        require(read(text+"cheat0_code = \"8203F000 0001\"\n",0).size()==1);
        require(read("cheat0_desc = \"Prueba\"\ncheat0_code = \"0203f000:12+0203f001:34\"",5).get(0).codes.equals("0203F000:12\n0203F001:34"));
        require(read("cheat0_desc = \"Ejemplo\"\ncheat0_code = \"3203F000+0000+basura\"",0).isEmpty());
        require(read("cheat0_desc = \"Ejemplo\"\ncheat0_code = \"3203F000+0000\"\ncheat0_desc = \"duplicado\"",0).isEmpty());
        // A malformed duplicate may be a corrupt attempt to replace an
        // otherwise valid value. Neither order is permission to keep it.
        String valid0="cheat0_desc = \"Old label\"\ncheat0_code = \"8203F000+1234\"\n";
        String valid1="cheat1_desc = \"Known other row\"\ncheat1_code = \"8203F002+5678\"\n";
        String offLimit="cheat1024_desc = \"Outside parser index window\"\ncheat1024_code = \"8203F004+1111\"\n";
        for(String conflicting:new String[]{"cheat00_code = missing quotes\n",
                                            "cheat0_desc = \"truncated\n",
                                            "cheat0_code = \"8203F000+9999\" trailing\n"}){
            for(String sequence:new String[]{valid0+conflicting,conflicting+valid0}){
                String collection="cheats = 3\n"+sequence+valid1+offLimit;
                CheatCatalog.ParseReport report=CheatCatalog.parseLibretro(
                    new ByteArrayInputStream(collection.getBytes(StandardCharsets.UTF_8)),0);
                require(report.total==3&&report.invalidFields==1&&report.badSyntax==0&&report.overLimit==1);
                require(report.rows.size()==1&&report.rows.get(0).name.equals("Known other row"));
            }
        }
        List<CheatCatalog.Entry> mgba=read("\ufeff!disabled\r\n# Poción\r\n8203F000 0001\r\n"
          +"!PARv3 raw\n# Otro tipo\n0223F000 00003344\n"
          +"!master\n# directorio no admitido\n0223F000 00005555\n"
          +"!reset\n# listado incompleto\n8203F000 0005\ntag falso\n"
          +"# siguiente\n8203F0020006\n",0);
        require(mgba.size()==3&&mgba.get(0).name.equals("Poción")&&mgba.get(0).format==0);
        require(mgba.get(1).format==4&&mgba.get(1).codes.equals("0223F000 00003344"));
        require(mgba.get(2).codes.equals("8203F002 0006")&&mgba.get(2).format==0);
        require(read("# comentario RetroArch\n"+text.replace("\ufeff",""),0).size()==2);
        require(read("# sin formato explícito\n8203F000 0001",3).isEmpty());
        require(read("!GSAv1 raw\n# GSA\n1203F000 00001122",0).get(0).format==2);
        require(read("!reset\n# VBA\n0203F000:01",5).get(0).format==5);
        try{CheatCatalog.read(new ByteArrayInputStream(new byte[CheatCatalog.MAX_BYTES+1]),0);throw new AssertionError("cap");}
        catch(IOException ok){}
        try{CheatCatalog.read(new ByteArrayInputStream(new byte[]{(byte)0xff}),0);throw new AssertionError("utf8");}
        catch(IOException ok){}
        System.out.println("PASS cheat catalog exact identity, isolated Spain revision, .cht formats, duplicate records, wrong formats, import bounds");
    }
}
