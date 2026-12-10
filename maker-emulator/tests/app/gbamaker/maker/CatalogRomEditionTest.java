package app.gbamaker.maker;
import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Locale;

public final class CatalogRomEditionTest {
    static void check(boolean ok){if(!ok)throw new AssertionError();}
    static String row(String name,CatalogRomEdition.Identity i){
        return String.format(Locale.ROOT,
            "game (\n rom ( name \"%s.gba\" size %d crc %08X md5 00000000000000000000000000000000 sha1 %s serial \"%s\" )\n)\n",
            name,i.size,i.crc,i.sha1,i.code);
    }
    static byte[] bytes(String s){return ("clrmamepro (\n)\n"+s).getBytes(StandardCharsets.UTF_8);}
    public static void main(String[] args)throws Exception{
        if(args.length==1){
            byte[] dat=Files.readAllBytes(new File(args[0]).toPath());
            check("Pokemon - Edicion Esmeralda (Spain)".equals(CatalogRomEdition.match(dat,
                new CatalogRomEdition.Identity("BPES","FE1558A3DCB0360AB558969E09B690888B846DD9",0x8c4d3108L,16777216))));
            System.out.println("PASS live No-Intro Spanish identity without ROM");
            return;
        }
        File t=File.createTempFile("synthetic-edition",".gba");
        try{
            byte[] fixture=new byte[512];fixture[0xb2]=(byte)0x96;
            System.arraycopy("BPES".getBytes(StandardCharsets.US_ASCII),0,fixture,0xac,4);
            Files.write(t.toPath(),fixture);
            CatalogRomEdition.Identity identity=CatalogRomEdition.identifyLocally(t);
            check(identity.size==512 && identity.code.equals("BPES"));
            String es=row("Example - Edicion Local (Spain)",identity);
            byte[] dat=bytes(es+row("Example (USA)",new CatalogRomEdition.Identity("BPEE",identity.sha1,identity.crc,identity.size)));
            check("Example - Edicion Local (Spain)".equals(CatalogRomEdition.match(dat,identity)));
            fixture[400]=1;Files.write(t.toPath(),fixture);
            check(CatalogRomEdition.match(dat,CatalogRomEdition.identifyLocally(t))==null);
            try{CatalogRomEdition.match(bytes(es+row("Unrelated",identity)),identity);throw new AssertionError();}
            catch(IOException expected){}
            check(!CatalogRomEdition.SOURCE.contains("BPES")&&!CatalogRomEdition.SOURCE.contains("?"));
            System.out.println("PASS localized identity from exact catalogue bytes, patched and ambiguous controls");
        }finally{t.delete();}
    }
}
