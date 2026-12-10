package com.gitsnup.mgbaandroid;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.zip.CRC32;

/** Generates app-readable cache records through the production code. No networking. */
final class CheatCatalogUiFixture {
    private static final String REV="0123456789abcdef0123456789abcdef01234567";
    private static String hash(byte[] bytes,String algorithm)throws Exception{
        StringBuilder s=new StringBuilder();
        for(byte b:MessageDigest.getInstance(algorithm).digest(bytes))s.append(String.format(Locale.ROOT,"%02X",b&255));
        return s.toString();
    }
    private static LibretroCheatCatalog.HttpResult body(int code,String text){
        return new LibretroCheatCatalog.HttpResult(code,null,text==null?null:text.getBytes(StandardCharsets.US_ASCII));
    }
    public static void main(String[] args)throws Exception{
        byte[] rom=Files.readAllBytes(Paths.get(args[0]));
        if(rom.length!=512||!"QACH".equals(new String(rom,0xac,4,StandardCharsets.US_ASCII)))
            throw new IllegalArgumentException("Authored lab ROM required");
        String sha=hash(rom,"SHA-256").toLowerCase(Locale.ROOT),sha1=hash(rom,"SHA-1");
        CRC32 crc=new CRC32();crc.update(rom);
        String mode=args[2], edition="QA Catalog (Spain)";
        final boolean mismatch=mode.equals("mismatch");
        String dat="clrmamepro (\n)\ngame (\n name \""+edition+"\"\n rom ( name \""+edition+
            ".gba\" size 512 crc "+String.format(Locale.ROOT,"%08X",mismatch?crc.getValue()^1:crc.getValue())+
            " md5 00000000000000000000000000000000 sha1 "+sha1+" serial \"QACH\" )\n)\n";
        String cht="cheats = "+(mode.equals("correct")?2:1)+"\ncheat0_desc=\"QA not CodeBreaker\"\n"+
            "cheat0_code=\"00000000+00000000\"\n";
        if(mode.equals("correct"))cht+="cheat1_desc=\"QA allowed row\"\ncheat1_code=\"82000100+1234\"\n";
        final String fake=cht;
        CheatIndex.Cart cart=new CheatIndex.Cart("QACH",rom[0xbc]&255,512,sha,sha1,crc.getValue());
        LibretroCatalogCache cache=new LibretroCatalogCache(new File(args[1]),(url,bound,etag)->{
            if(url.equals(LibretroCheatCatalog.REF))return body(200,"{\"object\":{\"sha\":\""+REV+"\"}}");
            if(url.equals(LibretroCheatCatalog.dat(REV)))return body(200,dat);
            if(!url.contains("QA%20Catalog%20%28Spain%29")||mismatch)throw new AssertionError("Wrong edition requested");
            return mode.equals("missing")?body(404,null):body(200,fake);
        });
        cache.refresh(cart);
        LibretroCatalogCache.Snapshot snap=cache.read(cart);
        if(snap==null)throw new AssertionError("Seed did not roundtrip");
        String status=CheatDiagnostics.catalogEmpty("Libretro",snap.match.edition,snap.match.artifact,
            snap.match.report,snap.match.rows.size());
        String expected;
        switch(mode){
            case "correct":expected=null;if(snap.match.rows.size()!=1||snap.match.report.badSyntax!=1)throw new AssertionError();break;
            case "mismatch":expected="Libretro no encontró una edición que coincida con tu ROM.";break;
            case "missing":expected="Libretro no tiene catálogo de trucos para esta edición.";break;
            case "unsupported":expected="El formato de estos códigos no es compatible.";break;
            default:throw new IllegalArgumentException(mode);
        }
        if(!java.util.Objects.equals(status,expected))throw new AssertionError(status);
        System.out.println("catalog-"+sha);
    }
}
