package com.gitsnup.mgbaandroid;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
public final class CheatIndexTest {
    private static void ok(boolean yes){if(!yes)throw new AssertionError();}
    private static InputStream in(String text){return new ByteArrayInputStream(text.getBytes(StandardCharsets.UTF_8));}
    private static void reject(String text,CheatIndex.Cart c)throws IOException{
        try{CheatIndex.contribution(in(text),c);throw new AssertionError("bad schema accepted");}
        catch(IOException expected){}
    }
    public static void main(String[] args)throws IOException{
        CheatIndex.Cart es=new CheatIndex.Cart("BPES",0,16777216,CheatCatalog.ES);
        CheatIndex.Cart us=new CheatIndex.Cart("BPEE",0,16777216,CheatCatalog.US);
        List<CheatIndex.Edition> all=CheatIndex.find("  Pokémon  Esmeralda ");
        ok(all.size()==2);
        CheatIndex.Edition s=CheatIndex.find("POKEMON Espana").get(0),e=CheatIndex.find("emerald inglés").get(0);
        ok(s.matches(es)&&!s.matches(us)&&e.matches(us)&&!e.matches(es));
        ok(s.source.endsWith("/5623")&&e.source.endsWith("/5630"));
        ok(CheatIndex.find("BPES").size()==1&&CheatIndex.find("BPEE").size()==1&&CheatIndex.find("Rubi").isEmpty());
        ok(!s.matches(new CheatIndex.Cart("BPES",0,16777216,CheatCatalog.US)));
        ok(!s.matches(new CheatIndex.Cart("BPES",1,16777216,CheatCatalog.ES)));
        ok(!s.matches(new CheatIndex.Cart("BPES",0,16777217,CheatCatalog.ES)));
        final String header=CheatIndex.MAGIC+"\n";
        final String spanish="BPES\t0\t16777216\t"+CheatCatalog.ES+"\t0\tPrueba ES\t8203F000 0001|8203F002 0002\tPrueba sintética, CC0";
        final String english="BPEE\t0\t16777216\t"+CheatCatalog.US+"\t5\tPrueba US\t0203f000:a1\tFixture";
        List<CheatCatalog.Entry> c=CheatIndex.contribution(in("\uFEFF"+header+"# test\n"+spanish+"\n"+english+"\n"+spanish),es);
        ok(c.size()==1&&c.get(0).name.equals("Prueba ES")&&c.get(0).codes.equals("8203F000 0001\n8203F002 0002"));
        ok(c.get(0).source.equals("Prueba sintética, CC0"));
        c=CheatIndex.contribution(in(header+spanish+"\n"+english),us);
        ok(c.size()==1&&c.get(0).name.equals("Prueba US")&&c.get(0).codes.equals("0203F000:A1"));
        ok(CheatIndex.contribution(in(header+spanish),null).isEmpty());
        ok(CheatIndex.contribution(in(header+spanish),new CheatIndex.Cart("BPES",0,16777216,CheatCatalog.US)).isEmpty());
        for(String bad:new String[]{spanish.replace("BPES","BPESS"),spanish.replace("\t0\t16777216","\t256\t16777216"),
            spanish.replace("16777216","33554433"),spanish.replace(CheatCatalog.ES,"ff"),
            spanish.replace("\t0\tPrueba","\t9\tPrueba"),spanish.replace("8203F002 0002","INJECT"),
            spanish.replace("CC0","CC0\u202e"),spanish.substring(0,spanish.lastIndexOf('\t'))})
            reject(header+bad,es);
        reject("OTHER-SCHEMA\n"+spanish,es);
        try{CheatIndex.contribution(new ByteArrayInputStream(new byte[CheatCatalog.MAX_BYTES+1]),es);throw new AssertionError("bounds");}
        catch(IOException expected){}
        System.out.println("PASS edición ES/EN, título multilingüe, fuente exacta, catálogo local, duplicados y 10 rechazos");
    }
}
