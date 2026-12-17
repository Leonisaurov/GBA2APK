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
        ok(all.size()==6);
        // Unknown scripts must remain search terms, not silently turn into
        // a blank filter (all editions) or disappear from a mixed query.
        if(!CheatIndex.find("ポケモン").isEmpty()||!CheatIndex.find("Изумруд").isEmpty()
            ||!CheatIndex.find("BPEE ポケモン").isEmpty())
            throw new AssertionError("non-Latin query matched an unrelated edition");
        ok(CheatIndex.find("ＢＰＥＳ").size()==1&&CheatIndex.find("ＢＰＥＳ").get(0).code.equals("BPES"));
        ok(CheatIndex.find("   ").equals(CheatIndex.find(null))&&CheatIndex.find(null).size()==6);
        CheatIndex.Edition s=CheatIndex.find("POKEMON Espana").get(0),e=CheatIndex.find("emerald inglés").get(0);
        ok(s.matches(es)&&!s.matches(us)&&e.matches(us)&&!e.matches(es));
        ok(s.source.endsWith("/5623")&&e.source.endsWith("/5630"));
        CheatIndex.Edition fr=CheatIndex.find("Emeraude francais").get(0), jp=CheatIndex.find("emerald japones").get(0);
        ok(fr.source.endsWith("/5647")&&jp.source.endsWith("/5611"));
        CheatIndex.Cart frCart=new CheatIndex.Cart("BPEF",0,16777216,"e79b40e6189550b4870b06918a5c59e04d3a2e1d7c92718aeda92181201f51e4");
        CheatIndex.Cart jpCart=new CheatIndex.Cart("BPEJ",0,16777216,"33f5610b9186b4add09fef68895deb00f552b997b3d133b5a961e5123506343c");
        ok(fr.matches(frCart)&&jp.matches(jpCart)&&!fr.matches(jpCart)&&!jp.matches(frCart));
        ok(CheatIndex.installed(frCart)==fr&&CheatIndex.installed(jpCart)==jp);
        CheatIndex.Edition de=CheatIndex.find("BPED").get(0), it=CheatIndex.find("BPEI").get(0);
        ok(de.source.endsWith("/5646")&&it.source.endsWith("/5657"));
        ok(!de.matches(new CheatIndex.Cart("BPED",0,16777216,null))&&
            !it.matches(new CheatIndex.Cart("BPEI",0,16777216,CheatCatalog.US)));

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
        String otherSource=spanish.replace("Prueba sintética, CC0","Otro catálogo, CC0");
        String otherLabel=spanish.replace("Prueba ES","Puntos extra");
        String differentImplementation=spanish.replace("8203F002 0002","8203F002 0003");
        String normalizedDuplicate=spanish.replace("8203F000","8203f000");
        String wrongRevision=spanish.replace("\t0\t16777216","\t1\t16777216");
        c=CheatIndex.contribution(in(header+String.join("\n",spanish,otherSource,
            normalizedDuplicate,otherLabel,differentImplementation,wrongRevision,english)),es);
        if(c.size()!=4)throw new AssertionError("catalog discarded exact-edition provenance or admitted another edition");
        ok(c.get(0).codes.equals(c.get(1).codes)&&c.get(0).codes.equals(c.get(2).codes)
            &&c.get(1).source.equals("Otro catálogo, CC0")&&c.get(2).name.equals("Puntos extra")
            &&c.get(3).codes.endsWith("0003"));
        StoredCheats library=new StoredCheats();
        for(CheatCatalog.Entry row:c)library.add(row.format,row.name,row.codes,row.source);
        ok(library.entries().size()==2&&library.entries().get(0).source.equals("Prueba sintética, CC0"));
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
