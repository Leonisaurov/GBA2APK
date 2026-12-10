package app.gbamaker.maker;

import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;

public final class AdditionalCoverCatalogTest {
    private static void check(boolean okay,String name){if(!okay)throw new AssertionError(name);}
    private static List<RetailCoverCatalog.Entry> find(List<String> index,String title,String alias,int region,String hint){
        return RetailCoverCatalog.find(index,title,alias,region,hint);
    }

    public static void main(String[] args) throws Exception {
        boolean live=args.length==1;
        List<String> index=live?Files.readAllLines(Paths.get(args[0]),StandardCharsets.UTF_8):Arrays.asList(
            "Named_Boxarts/Pokemon - Edicion Esmeralda (Spain).png",
            "Named_Titles/Pokemon - Edicion Esmeralda (Spain).png",
            "Named_Snaps/Pokemon - Edicion Esmeralda (Spain).png",
            "Named_Boxarts/Pokemon - Emerald Version (USA, Europe).png",
            "Named_Boxarts/Legend of Zelda, The - The Minish Cap (USA) (Demo) (Kiosk).png",
            "Named_Boxarts/Legend of Zelda, The - The Minish Cap (USA).png",
            "Named_Boxarts/Metroid Fusion (USA).png",
            "Named_Boxarts/Metroid Fusion (USA) (Virtual Console).png",
            "Named_Boxarts/Metroid Fusion (Europe) (Rev 1).png",
            "Named_Snaps/Metroid Fusion (USA).png",
            "Named_Titles/Advance Wars 2 - Black Hole Rising (USA).png",
            "Named_Boxarts/../bad.png");
        List<RetailCoverCatalog.Entry> spanish=find(index,"Pokémon Edición Esmeralda","Pokémon Emerald",1,"BPES");
        check(spanish.size()==3,"Spanish edition three exact artwork types");
        check(spanish.get(0).url.endsWith("/Named_Boxarts/Pokemon%20-%20Edicion%20Esmeralda%20(Spain).png"),"exact upstream Spanish cover");
        check(spanish.get(1).url.contains("/Named_Titles/")&&spanish.get(2).url.contains("/Named_Snaps/"),"Spanish title and gameplay");
        check(find(index,"Pokémon Edición Esmeralda","Pokémon Emerald",2,"BPES").get(0).url.contains("(USA,%20Europe)"),"explicit region overrides local preference");
        check(find(index,"Pokémon Edición Esmeralda","Pokémon Emerald",0,"BPES").get(0).url.contains("(Spain)"),"regional variant preferred when filter is Any");
        check(find(index,"Pokémon Edición Esmeralda","Pokémon Emerald",4,"BPES").isEmpty(),"no result without exact local or alias Japanese title");
        for(RetailCoverCatalog.Entry entry:spanish){
            check(RetailCoverCatalog.allowed(entry.url)&&RetailCoverCatalog.retailerAttribution(entry.credit()),"media fixed to reviewable HTTPS prefix and source");
            check(!CoverCatalogPolicy.thumbnail(entry.url),"retail and licensed providers are separate");
            check(!RetailCoverCatalog.allowed(entry.url+"?ref=private")
                &&!RetailCoverCatalog.allowed(entry.url.replace("https:","http:"))
                &&!RetailCoverCatalog.allowed(entry.url.replace("raw.githubusercontent.com","raw.githubusercontent.com.evil.invalid"))
                &&!RetailCoverCatalog.allowed(entry.url.replace("Named_Boxarts/","Named_Boxarts/%2e%2e%2f").replace("Named_Titles/","Named_Titles/%2e%2e%2f").replace("Named_Snaps/","Named_Snaps/%2e%2e%2f")),
                "reject suffix, downgrade, encoded traversal and arbitrary hosts");
        }
        List<RetailCoverCatalog.Entry> zelda=find(index,"The Legend of Zelda: The Minish Cap",null,2,"");
        check(!zelda.isEmpty()&&zelda.get(0).url.contains("Minish%20Cap%20(USA).png"),"game not in old hard-coded database, articles normalized");
        check(zelda.stream().noneMatch(c->c.url.contains("Demo")||c.url.contains("Kiosk")),"never quietly substitute demo or kiosk box");
        List<RetailCoverCatalog.Entry> metroid=find(index,"Metroid Fusion",null,2,"");
        check(!metroid.isEmpty()&&metroid.stream().noneMatch(c->c.url.contains("Virtual")),"Metroid exact ordinary games, no Virtual Console mismatch");
        check(!find(index,"Metroid Fusion (USA) (Virtual Console)",null,2,"").isEmpty(),"explicit version can match");
        check(find(index,"Metroid",null,0,"").isEmpty(),"don't search other games on partial ambiguous title");
        check(find(index,"/private/Metroid Fusion.gba",null,0,"").isEmpty(),"no local paths allowed");
        check(!RetailCoverCatalog.validPath("Named_Logos/logo.png")&&!RetailCoverCatalog.validPath("Named_Boxarts/a/b.png"),
            "only three known artwork directories with one file segment");
        List<String> hardware=CartridgePhotoCatalog.sources("BPES",0,false);
        check(hardware.size()==2&&hardware.stream().allMatch(CartridgePhotoCatalog::allowed),"Gekkio remains a separate licensed photo source");
        check(CartridgePhotoCatalog.sources("BPES",0,true).isEmpty(),"no stock PCB assumed for patches");
        System.out.println("PASS "+(live?"live index":"fixture")+" matches Esmeralda, Minish Cap, Metroid; exact regions/variants and bounded source policy.");
    }
}
