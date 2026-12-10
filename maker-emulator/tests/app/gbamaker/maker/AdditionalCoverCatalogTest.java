package app.gbamaker.maker;
import java.util.List;

public final class AdditionalCoverCatalogTest {
    private static void check(boolean okay,String name){if(!okay)throw new AssertionError(name);}
    public static void main(String[] args){
        List<RetailCoverCatalog.Entry> es=RetailCoverCatalog.find("BPES","Pokémon Emerald",false);
        check(es.size()==5,"Spanish edition offers five reviewed choices");
        check(es.get(0).url.endsWith("/Named_Boxarts/Pokemon%20-%20Edicion%20Esmeralda%20(Spain).png"),
            "exact upstream Spanish cover");
        check(es.get(1).url.contains("/Named_Titles/")&&es.get(2).url.contains("/Named_Snaps/"),
            "real Spanish title and gameplay cards");
        check(RetailCoverCatalog.find("BPEJ",null,false).get(0).code.equals("BPEJ"),"JP exact first");
        check(RetailCoverCatalog.find("BPEE",null,false).get(0).code.equals("BPEE"),"English exact first");
        check(RetailCoverCatalog.find("BPES","Pokémon Emerald",true).isEmpty(),"no base attribution assumed for patches");
        check(RetailCoverCatalog.find("APOT","Apotris",false).isEmpty(),"unknown alias does not fetch guessed file");
        for(RetailCoverCatalog.Entry e:es){
            check(RetailCoverCatalog.allowed(e.url)&&RetailCoverCatalog.retailerAttribution(e.credit()),
                "allow only reviewed immutable URL and keep source in credit");
            check(!CoverCatalogPolicy.thumbnail(e.url),"no retail URL enters free licensed provider");
            check(!RetailCoverCatalog.allowed(e.url+"?ref=private")
                &&!RetailCoverCatalog.allowed(e.url.replace("https:","http:"))
                &&!RetailCoverCatalog.allowed(e.url.replace("raw.githubusercontent.com","raw.githubusercontent.com.evil.invalid")),
                "reject suffix, downgrade and arbitrary hosts");
        }
        check(RetailCoverCatalog.find("BPRS","Pokémon FireRed",false).get(0).url.endsWith("(Spain).png"),
            "Spanish FireRed precedes English art even if display title is English");
        check(RetailCoverCatalog.find("AMTE",null,false).get(0).url.endsWith("Metroid%20Fusion%20(USA).png"),
            "separate game family by exact code");
        check(RetailCoverCatalog.find("", "Mario Kart - Super Circuit",false).size()==1,
            "normalized full title without a cartridge code");
        check(RetailCoverCatalog.find("", "Metroid",false).isEmpty(),"no guesses from partial title");
        check(RetailCoverCatalog.find("AMTE",null,true).isEmpty(),"no stock art assumed for patched Metroid");
        for(String code:new String[]{"BPRS","BPGS","AXVS","AXPS","BPRE","BPGE","AXVE","AXPE","AWRE","AW2E","BZME","AMKE","AMTE"}){
            RetailCoverCatalog.Entry e=RetailCoverCatalog.find(code,null,false).get(0);
            check(e.code.equals(code)&&RetailCoverCatalog.allowed(e.url),"verified extra entry "+code);
        }
        List<String> hardware=CartridgePhotoCatalog.sources("BPES",0,false);
        check(hardware.size()==2&&CartridgePhotoCatalog.allowed(hardware.get(0))&&CartridgePhotoCatalog.allowed(hardware.get(1)),
            "two reviewed PCB photos");
        check(!CartridgePhotoCatalog.allowed(hardware.get(0).replace("_02_pcb_front","_01_front")),
            "photo of copyrighted label not approved");
        check(CartridgePhotoCatalog.sources("BPEE",0,false).isEmpty()
            &&CartridgePhotoCatalog.sources("BPES",1,false).isEmpty()
            &&CartridgePhotoCatalog.sources("BPES",0,true).isEmpty(),"not silently retagged as other region, revision or patch");
        check(CartridgePhotoCatalog.LICENSE.endsWith("/by-sa/4.0/"),"photo adaptation retains share-alike license");
        System.out.println("PASS exact Esmeralda real source fixtures, region order, restricted destinations and source credits");
    }
}
