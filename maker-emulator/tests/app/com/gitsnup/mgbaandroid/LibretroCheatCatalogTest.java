package com.gitsnup.mgbaandroid;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.io.IOException;

public final class LibretroCheatCatalogTest {
    static final String EN="F3AE088181BF583E55DAF962A92BB46F4F1D07B7", ES="FE1558A3DCB0360AB558969E09B690888B846DD9";
    static final CheatIndex.Cart BPEE=new CheatIndex.Cart("BPEE",0,16777216,CheatCatalog.US,EN,0x1f1c08fbL);
    static final CheatIndex.Cart BPES=new CheatIndex.Cart("BPES",0,16777216,CheatCatalog.ES,ES,0x8c4d3108L);
    static byte[] raw(String s){return s.getBytes(StandardCharsets.UTF_8);}
    static final String CHT="cheats = 2\ncheat0_desc = \"Sintético\"\ncheat0_code = \"82000000+0001\"\ncheat1_desc=\"Malo\"\ncheat1_code=\"NOPE\"\n";
    static String game(String name,String serial,String crc,String sha1){
        return "game (\n name \""+name+"\"\n rom ( name \""+name+".gba\" size 16777216 crc "+crc+
            " md5 00000000000000000000000000000000 sha1 "+sha1+" serial \""+serial+"\" )\n)\n";
    }
    static void check(boolean ok){if(!ok)throw new AssertionError();}
    public static void main(String[] args)throws Exception{
        if(args.length==1 && args[0].equals("--live")){
            LibretroCheatCatalog.Match en=LibretroCheatCatalog.lookup(BPEE,LibretroCheatCatalog::get);
            LibretroCheatCatalog.Match es=LibretroCheatCatalog.lookup(BPES,LibretroCheatCatalog::get);
            check(en.edition!=null&&en.rows.size()==64&&es.edition!=null&&es.rows.isEmpty());
            System.out.println("Live: "+en.edition+" "+en.rows.size()+" syntactic groups; "+es.edition+" has no matching file");
            return;
        }
        String name="A & B (USA, Europe) (Rev 1)";
        String first=game(name,"BPEE","1F1C08FB",EN);
        String dat="clrmamepro (\n)\n"+first+game("A & B (Spain)","BPES","8C4D3108",ES);
        String revision="493bd57d76085920649f3e2e07fb14c766fc638b";
        List<String> urls=new ArrayList<>();
        LibretroCheatCatalog.Source source=(url,bound)->{
            urls.add(url);
            check(!url.contains(EN)&&!url.contains(ES)&&!url.contains("BPEE")&&!url.contains("BPES")&&!url.contains("?"));
            if(url.equals(LibretroCheatCatalog.REF)){
                check(bound==LibretroCheatCatalog.REF_LIMIT);
                return raw("{\"object\":{\"sha\":\""+revision+"\"}}");
            }
            if(url.equals(LibretroCheatCatalog.dat(revision))){check(bound==LibretroCheatCatalog.DAT_LIMIT);return raw(dat);}
            check(bound==CheatCatalog.MAX_BYTES);
            if(url.endsWith("A%20%26%20B%20%28USA%2C%20Europe%29%20%28Rev%201%29%20%28Code%20Breaker%29.cht"))return raw(CHT);
            check(url.contains("Spain"));return null;
        };
        LibretroCheatCatalog.Match en=LibretroCheatCatalog.lookup(BPEE,source);
        check(name.equals(en.edition)&&en.rows.size()==1&&en.rows.get(0).source.equals("Libretro · "+name)&&urls.size()==3);
        check(en.report.declared==2&&en.report.total==2&&en.report.badSyntax==1&&en.report.notParsed()==1);
        CheatCatalog.ParseReport malformed=CheatCatalog.parseLibretro(new java.io.ByteArrayInputStream(raw(
            "cheats = 2\ncheat0_desc=broken\ncheat0_code=\"82000000 0001\"\ncheat1_code=\"82000000 0001\"\n")),0);
        check(malformed.total==2&&malformed.invalidFields==2&&malformed.rows.isEmpty());
        check(CheatDiagnostics.nativeReason(-13)==CheatDiagnostics.Reason.OUTSIDE_RAM
            &&CheatDiagnostics.nativeReason(-10)==CheatDiagnostics.Reason.NATIVE_SYNTAX
            &&CheatDiagnostics.nativeReason(-1)==CheatDiagnostics.Reason.UNAVAILABLE);
        LibretroCheatCatalog.Match es=LibretroCheatCatalog.lookup(BPES,source);
        check(es.edition.endsWith("(Spain)")&&es.rows.isEmpty()&&urls.size()==8);
        CheatIndex.Cart forged=new CheatIndex.Cart("BPEE",0,16777216,CheatCatalog.US,EN,0x8c4d3108L);
        LibretroCheatCatalog.Match mismatch=LibretroCheatCatalog.lookup(forged,source);
        check(mismatch.edition==null&&urls.size()==10);
        String noCatalog=CheatDiagnostics.catalogEmpty("Libretro",es.edition,es.artifact,es.report,0);
        String noMatch=CheatDiagnostics.catalogEmpty("Libretro",mismatch.edition,mismatch.artifact,mismatch.report,0);
        check(noCatalog.contains("no tiene catálogo")&&noMatch.contains("coincida con tu ROM")&&!noMatch.equals(noCatalog));
        check(CheatDiagnostics.catalogEmpty("Libretro",en.edition,en.artifact,en.report,1)==null);
        LibretroCheatCatalog.Match bad=LibretroCheatCatalog.fromArtifact(name,revision,en.artifact,raw(
            "cheats = 1\ncheat0_desc=\"Sintético\"\ncheat0_code=\"NOPE\"\n"));
        LibretroCheatCatalog.Match explicitlyEmpty=LibretroCheatCatalog.fromArtifact(name,revision,en.artifact,raw("cheats = 0\n"));
        check(explicitlyEmpty.rows.isEmpty()&&explicitlyEmpty.report.declared==0&&explicitlyEmpty.report.total==0);
        String unsupported=CheatDiagnostics.catalogEmpty("Libretro",bad.edition,bad.artifact,bad.report,0);
        check(unsupported.contains("formato")&&!unsupported.equals(noMatch)&&!unsupported.equals(noCatalog));
        for(String empty:new String[]{noCatalog,noMatch,unsupported}){
            check(CheatDiagnostics.pickerEmpty(0,empty).equals(empty));
            check(empty.length()<76&&!empty.contains("\n"));
        }
        check(CheatDiagnostics.pickerEmpty(1,null).contains("filtros"));
        String copy="\nCaché: 11/12/26, 1:30";
        String normal=CheatDiagnostics.pickerSummary(2,0,3,1,copy,false);
        check(normal.equals("2 elegidos · 3 resultados\nFormato no admitido: 1"+copy));
        String failed=CheatDiagnostics.pickerSummary(2,0,3,1,copy,true);
        check(failed.equals("No se actualizó. Se conserva la copia.\n"+normal));
        check(failed.indexOf("Se conserva la copia")<failed.indexOf("Formato no admitido"));
        String checkedEarlier="\nConsultada: 11/12/26, 1:30";
        check(CheatDiagnostics.pickerSummary(0,0,0,0,checkedEarlier,true)
            .equals("No se actualizó. Se conserva la copia.\n0 elegidos · 0 resultados"+checkedEarlier));
        check(CheatDiagnostics.pickerSummary(2,0,3,1,"\nConsultada: 11/12/26, 1:32",false)
            .equals("2 elegidos · 3 resultados\nFormato no admitido: 1\nConsultada: 11/12/26, 1:32"));
        String explanation=CheatDiagnostics.explanation(en.report,1,java.util.Collections.emptyMap());
        check(explanation.contains("Formato no admitido: 1")&&!explanation.contains("Datos inválidos"));
        // Exercise the same provider artifact conversion used for a fresh or
        // cached exact-edition result, including the text shown in its details.
        LibretroCheatCatalog.Match partiallyCorrupt=LibretroCheatCatalog.fromArtifact(name,revision,en.artifact,raw(
            "cheats = 3\ncheat0_desc=\"Conflicting row\"\ncheat0_code=\"82000000 0001\"\ncheat00_code=broken\n"+
            "cheat1_desc=\"Unrelated row\"\ncheat1_code=\"82000002 0002\"\n"+
            "cheat1024_desc=\"Index outside cap\"\ncheat1024_code=\"82000004 0003\"\n"));
        check(partiallyCorrupt.rows.size()==1&&partiallyCorrupt.rows.get(0).name.equals("Unrelated row"));
        String details=CheatDiagnostics.explanation(partiallyCorrupt.report,1,java.util.Collections.emptyMap());
        check(details.contains("En el catálogo: 3 · admitidos: 1")&&
              details.contains("Datos inválidos o incompletos: 1")&&
              details.contains("Por encima del límite de lectura: 1")&&!details.contains("Formato no admitido:"));
        // Fail even if an earlier closed row matches: a truncated tail could
        // hide an alternate title or misrepresent an edition as not listed.
        for(String invalid:new String[]{"clrmamepro (\n)\n","clrmamepro (\n"+first,
                dat+"game (\n name \"unfinished\"\n",dat+")\n"}){
            try{LibretroCheatCatalog.identify(raw(invalid),BPEE);throw new AssertionError();}
            catch(IOException expected){}
        }
        try{LibretroCheatCatalog.identify(raw(dat+game("Other","BPEE","1F1C08FB",EN)),BPEE);throw new AssertionError();}
        catch(IOException expected){}
        try{LibretroCheatCatalog.identify(raw("clrmamepro (\n)\n"+game("../bad","BPEE","1F1C08FB",EN)),BPEE);throw new AssertionError();}
        catch(IOException expected){}
        try{LibretroCheatCatalog.sourceRevision(raw("{\"object\":{\"sha\":\"../../main\"}}"));throw new AssertionError();}
        catch(IOException expected){}
        System.out.println("Libretro exact No-Intro identity, edition-qualified URL, privacy and refusal gates passed");
    }
}
