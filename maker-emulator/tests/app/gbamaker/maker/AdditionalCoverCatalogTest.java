package app.gbamaker.maker;

import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;

public final class AdditionalCoverCatalogTest {
    private static void check(boolean okay,String name){if(!okay)throw new AssertionError(name);}
    private static List<RetailCoverCatalog.Entry> find(List<String> index,String title,String alias,int region,String hint){
        return RetailCoverCatalog.find(index,title,alias,region,hint);
    }

    private static void languageAndArtworkCases(){
        List<String> index=Arrays.asList(
            "Named_Boxarts/Synthetic World (USA, Europe) (En,Fr,De,Es,It,Nl).png",
            "Named_Titles/Synthetic World (USA, Europe) (En,Fr,De,Es,It,Nl).png",
            "Named_Boxarts/Synthetic Track (Europe) (Es,Pt,Fr,De,Nl,It).png",
            "Named_Boxarts/Synthetic Track (Europe) (Es,Pt,Fr,De,Nl,It) (Rev 1).png",
            "Named_Boxarts/Synthetic World (Europe) (En,Zz).png",
            "Named_Boxarts/Synthetic World (Europe) (En,,Es).png",
            "Named_Boxarts/Synthetic World (Europe) (En,Nl) (Demo).png",
            "Named_Boxarts/Synthetic Art (USA, Europe).png",
            "Named_Boxarts/Synthetic Art (Europe, USA) (Alternate).png",
            "Named_Boxarts/Synthetic Art (USA, Europe) (Alt).png",
            "Named_Boxarts/Synthetic Art (USA, Europe) (Alt 2).png",
            "Named_Boxarts/Synthetic Art (Spain) (Alt).png",
            "Named_Boxarts/Synthetic Art (Europe) (Alt) (Virtual Console).png",
            "Named_Boxarts/Synthetic Art (Europe) (Prototype) (Alternate).png",
            "Named_Boxarts/Synthetic Art (Europe) (Alt Text).png");
        List<RetailCoverCatalog.Entry> world=find(index,"Synthetic World",null,3,"");
        check(world.size()==2&&world.get(0).title.endsWith("(En,Fr,De,Es,It,Nl)"),"six languages preserve prior Europe region");
        check(find(index,"Synthetic World",null,1,"").isEmpty(),"Es language alone never means Spain");
        check(find(index,"Synthetic World (USA, Europe) (En,Fr,De,Es,It,Nl)",null,3,"").size()==2,
            "a full upstream edition label still matches its region");
        List<RetailCoverCatalog.Entry> track=find(index,"Synthetic Track (Europe) (Rev 1)",null,3,"");
        List<RetailCoverCatalog.Entry> revisions=find(index,"Synthetic Track (Europe)",null,3,"");
        check(revisions.size()==2&&!revisions.get(0).title.endsWith("(Rev 1)")&&revisions.get(1).title.endsWith("(Rev 1)"),
            "unqualified searches show base and distinct revision, base first");
        check(revisions.get(0).editionLabel.equals("Base")&&revisions.get(1).editionLabel.equals("Rev. 1"),
            "compact revision labels remain distinguishable when the title wraps");
        List<String> duplicated=new ArrayList<>(index);
        duplicated.add("Named_Boxarts/Synthetic Track (Europe) (Es,Pt,Fr,De,Nl,It) (Rev 1).png");
        check(find(duplicated,"Synthetic Track",null,3,"").size()==2,"same revision/path still deduplicates");
        check(find(duplicated,"Synthetic Track",null,1,"").isEmpty(),"another revision cannot escape the Spain filter");
        check(track.size()==1&&track.get(0).title.endsWith("(Rev 1)"),"language suffix doesn't alter revision enforcement");
        check(find(index,"Synthetic Track (Europe) (Rev 2)",null,3,"").isEmpty(),"unknown revision not substituted");
        List<RetailCoverCatalog.Entry> art=find(index,"Synthetic Art",null,3,"");
        check(art.size()==3&&art.get(0).title.endsWith("(USA, Europe)")
            &&art.stream().anyMatch(e->e.title.endsWith("(Alt 2)")), "standard plus distinct alternate artworks survive region and dedupe");
        check(art.stream().anyMatch(e->e.editionLabel.equals("Base · Alternativa 2")),
            "numbered alternate is explicit without title suffix");
        check(find(index,"Synthetic Art (Alternate)",null,3,"").size()==1,
            "explicit alternate matches only same variant, not alternate 2 or standard");
        check(find(index,"Synthetic Art",null,1,"").size()==1,"alternate artwork cannot cross a regional filter");
        check(art.stream().noneMatch(e->e.title.contains("Virtual Console")||e.title.contains("Prototype")||e.title.contains("Alt Text")),
            "art qualifier cannot bypass edition vetoes or normalize unknown suffixes");
    }

    private static void explicitRegionLabels(){
        List<String> paths=Arrays.asList(
            "Named_Boxarts/Test Game (Korea).png",
            "Named_Boxarts/Test Game (China).png",
            "Named_Boxarts/Test Game (World).png",
            "Named_Boxarts/Test Game (USA, Europe) (En,Fr,Es).png",
            "Named_Boxarts/Test Game (En,Es).png");
        List<RetailCoverCatalog.Entry> all=find(paths,"Test Game",null,0,"");
        check(all.size()==5,"other geographies cannot dedupe into one regionless variant");
        Set<String> labels=new HashSet<>();
        for(RetailCoverCatalog.Entry entry:all)labels.add(entry.regionLabel);
        check(labels.equals(new HashSet<>(Arrays.asList("Korea","China","Mundial","Europa, EE. UU.","Sin región indicada"))),
            "region label comes from actual index entry, not language or searched region");
        check(find(paths,"Test Game",null,1,"").isEmpty(),"Es language doesn't imply Spain");
        List<RetailCoverCatalog.Entry> europe=find(paths,"Test Game",null,3,"");
        check(europe.size()==1&&europe.get(0).regionLabel.equals("Europa, EE. UU."),
            "actual multi-region label remains visible under narrow filter");
    }

    public static void main(String[] args) throws Exception {
        List<RetailCoverCatalog.Entry> kana=find(Arrays.asList(
            "Named_Boxarts/ホケモン (Japan).png","Named_Boxarts/ポケモン (Japan).png"),
            "ホ\u309aケモン",null,4,"");
        check(kana.size()==1&&kana.get(0).title.contains("ポケモン"),
            "Libretro exact comparison must not fold differently voiced titles into one entry");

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
        languageAndArtworkCases();
        explicitRegionLabels();
        if(live){
            check(find(index,"Batman Begins",null,3,"").stream().anyMatch(e->e.url.contains("/Named_Boxarts/")),
                "live Batman boxart with six languages and Europe");
            check(find(index,"The Lord of the Rings - The Two Towers",null,3,"").stream()
                .anyMatch(e->e.url.contains("/Named_Boxarts/")),"live Two Towers boxart with six languages and Europe");
            check(find(index,"Pokemon - Emerald Version",null,3,"").stream().anyMatch(e->e.url.endsWith("(Alternate).png")),
                "live Emerald alternate appears with Europe filter");
        }
        System.out.println("PASS "+(live?"live index":"fixture")+" exact regions, multilingual qualifiers, alternate artwork, edition vetos and source bounds.");
    }
}
