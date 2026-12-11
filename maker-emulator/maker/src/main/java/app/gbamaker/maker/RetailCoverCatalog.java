package app.gbamaker.maker;

import java.net.URI;
import java.net.URISyntaxException;
import java.text.Normalizer;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Matches titles against Libretro's GBA index, not a curated table of ROMs or images. */
final class RetailCoverCatalog {
    static final String INDEX="https://api.github.com/repos/libretro-thumbnails/Nintendo_-_Game_Boy_Advance/git/trees/master?recursive=1";
    private static final String SOURCE="https://github.com/libretro-thumbnails/Nintendo_-_Game_Boy_Advance/blob/master/";
    private static final String MEDIA="https://raw.githubusercontent.com/libretro-thumbnails/Nintendo_-_Game_Boy_Advance/master/";
    private static final String RETAIL_ATTRIBUTION="Libretro · portada del editor (uso personal elegido)";
    static final int MAX_PATHS=24000;
    static final String[] REGIONS={"Cualquier región","España","EE. UU. / Norteamérica","Europa","Japón","Francia","Alemania","Italia","Australia","Brasil"};
    private static final String[] REGION_KEYS={"","spain","usa","europe","japan","france","germany","italy","australia","brazil"};
    private static final Set<String> REGION_SET=new HashSet<>(Arrays.asList(REGION_KEYS));
    private static final Set<String> OTHER_REGIONS=new HashSet<>(Arrays.asList(
        "world","korea","china","taiwan","asia","canada","netherlands","sweden","denmark","russia","unknown"));
    private static final Set<String> LANGUAGES=new HashSet<>(Arrays.asList(Locale.getISOLanguages()));
    private static final Pattern EDITION_TAG=Pattern.compile(
        "rev [0-9]+|v ?[0-9 ]+|demo|sample|beta|prototype|proto|kiosk|virtual console|switch online|aftermarket|unl|pirate|test");
    private static final Pattern ART_TAG=Pattern.compile("(?:alt|alternate)(?: ([1-9][0-9]?))?");
    private static final Pattern TAIL=Pattern.compile("\\s*\\(([^()]*)\\)$");

    static final class Entry {
        final String title,url,page,editionLabel,regionLabel;
        Entry(String title,String path,String editionLabel,String regionLabel){
            String encoded=encode(path);
            this.title=title;url=MEDIA+encoded;page=SOURCE+encoded;this.editionLabel=editionLabel;this.regionLabel=regionLabel;
        }
        String credit(){return RETAIL_ATTRIBUTION+"\n"+title+"\n"
            +"Arte de sus titulares; Libretro lo cataloga. No hay una licencia libre verificada para este arte.\n"
            +url+"\n"+page+"\nAdaptación: redimensionada como ícono.\n";}
    }
    private static final class Card {
        final String basename,display,matchKey,region,version,artVariant;
        final int kind;
        Card(String path){
            int slash=path.indexOf('/');kind=kind(path.substring(0,slash));
            basename=path.substring(slash+1);
            display=basename.substring(0,basename.length()-4);
            Name n=identify(display);matchKey=n.title;region=n.regions;version=n.version;artVariant=n.artVariant;
        }
        Entry entry(){
            String folder=kind==0?"Named_Boxarts":kind==1?"Named_Titles":"Named_Snaps";
            String label=kind==0?"Carátula":kind==1?"Pantalla de título":"Captura del juego";
            String revision=version.isEmpty()?"Base":version.matches("rev [0-9]+")
                ?"Rev. "+version.substring(4):"Edición especial";
            String alternate=artVariant.isEmpty()?"":artVariant.equals("alternate")
                ?" · Alternativa":" · Alternativa "+artVariant.substring("alternate ".length());
            return new Entry(label+" · "+display,folder+"/"+basename,revision+alternate,displayRegions(region));
        }
    }

    private RetailCoverCatalog(){}

    static List<Entry> find(List<String> paths,String approvedTitle,String alias,int regionSelection,String codeHint){
        if(approvedTitle==null || approvedTitle.length()>160 || approvedTitle.indexOf('/')>=0 ||
            approvedTitle.indexOf('\\')>=0 || approvedTitle.contains("://"))return Collections.emptyList();
        Name requested=identify(approvedTitle.replaceFirst("(?i)\\.gba$",""));
        if(requested.title.length()<2)return Collections.emptyList();
        String other=alias==null?"":identify(alias).title;
        if(regionSelection<0 || regionSelection>=REGIONS.length)return Collections.emptyList();
        String regionFilter=REGION_KEYS[regionSelection];
        String preferred=!requested.regions.isEmpty()?requested.regions:regionHint(codeHint);
        List<Card> candidates=new ArrayList<>();
        for(String path:paths){
            if(!validPath(path))continue;
            Card card=new Card(path);
            if (!(requested.title.equals(card.matchKey) || (!other.isEmpty()&&other.equals(card.matchKey))))continue;
            if(!regionFilter.isEmpty()&&!hasRegion(card.region,regionFilter))continue;
            if(!requested.version.isEmpty()&&!requested.version.equals(card.version))continue;
            if(!requested.artVariant.isEmpty()&&!requested.artVariant.equals(card.artVariant))continue;
            // A regular title must not return demo, kiosk or Virtual Console art silently.
            if(requested.version.isEmpty()&&!card.version.isEmpty()&&!card.version.matches("rev [0-9]+"))continue;
            candidates.add(card);
        }
        candidates.sort(Comparator.comparingInt((Card c)->score(c,requested,preferred)).reversed()
            .thenComparing(c->c.basename,String.CASE_INSENSITIVE_ORDER).thenComparingInt(c->c.kind));
        List<Entry> result=new ArrayList<>();
        Set<String> seen=new HashSet<>();
        for(Card c:candidates){
            if(!seen.add(c.kind+"\t"+c.region+"\t"+c.version+"\t"+c.artVariant))continue;
            result.add(c.entry());
            if(result.size()==CoverSearchPlan.MAX_RESULTS)break;
        }
        return result;
    }

    private static int score(Card c,Name query,String preferred){
        return (query.title.equals(c.matchKey)?120:90)
            +(hasRegion(c.region,preferred)?60:0)
            +(c.version.isEmpty()?10:0)+(c.kind==0?8:c.kind==1?5:3)+(c.artVariant.isEmpty()?1:0);
    }
    private static boolean hasRegion(String labels,String wanted){
        if(wanted.isEmpty())return false;
        for(String a:wanted.split(","))for(String b:labels.split(","))if(a.equals(b))return true;
        return false;
    }
    private static String displayRegions(String regions){
        if(regions.isEmpty())return "Sin región indicada";
        List<String> labels=new ArrayList<>();
        for(String region:regions.split(",")){
            if(region.equals("unknown")){labels.add("Sin región indicada");continue;}
            if(region.equals("world")){labels.add("Mundial");continue;}
            if(region.equals("usa")){labels.add("EE. UU.");continue;}
            int known=Arrays.asList(REGION_KEYS).indexOf(region);
            if(known>0)labels.add(REGIONS[known]);
            else labels.add(Character.toUpperCase(region.charAt(0))+region.substring(1));
        }
        return String.join(", ",labels);
    }
    static String regionHint(String code){
        if(code==null||!code.matches("[A-Z0-9]{4}"))return "";
        switch(code.charAt(3)){
            case 'S':return "spain"; case 'E':return "usa"; case 'P':return "europe";
            case 'J':return "japan"; case 'F':return "france"; case 'D':return "germany";
            case 'I':return "italy"; case 'U':return "australia"; default:return "";
        }
    }
    private static final class Name{
        final String title,regions,version,artVariant;
        Name(String title,String regions,String version,String artVariant){
            this.title=title;this.regions=regions;this.version=version;this.artVariant=artVariant;
        }
    }
    private static Name identify(String title){
        Set<String> regions=new TreeSet<>();
        List<String> versions=new ArrayList<>();
        String artVariant="";
        for(int limit=0;limit<6;limit++){
            Matcher m=TAIL.matcher(title);
            if(!m.find())break;
            String text=key(m.group(1));
            String[] groups=m.group(1).split(",",-1);
            boolean geography=groups.length<=16, languages=groups.length<=16;
            for(String group:groups){
                String token=key(group);
                geography&=!token.isEmpty()&&(REGION_SET.contains(token)||OTHER_REGIONS.contains(token));
                String language=group.trim().toLowerCase(Locale.ROOT);
                languages&=language.length()==2&&LANGUAGES.contains(language);
            }
            Matcher art=ART_TAG.matcher(text);
            if(geography){
                for(String group:groups){
                    String token=key(group);
                    regions.add(token);
                }
            }else if(languages){
                // Languages do not imply a country; keep peeling until the region.
            }else if(art.matches()&&artVariant.isEmpty()){
                artVariant=art.group(1)==null?"alternate":"alternate "+art.group(1);
            }else if(EDITION_TAG.matcher(text).matches()){
                versions.add(text);
            }else break;
            title=title.substring(0,m.start());
        }
        Collections.reverse(versions);
        String normalized=key(title).replaceAll("(^| )(the|edition|edicion|version)(?= |$)"," ").replaceAll(" +"," ").trim();
        return new Name(normalized,String.join(",",regions),String.join(" ",versions),artVariant);
    }
    private static String key(String title){
        return Normalizer.normalize(title,Normalizer.Form.NFKD).toLowerCase(Locale.ROOT).replaceAll("\\p{M}+","")
            .replaceAll("[^\\p{L}\\p{N}]+"," ").trim();
    }
    private static int kind(String folder){
        if(folder.equals("Named_Boxarts"))return 0;
        if(folder.equals("Named_Titles"))return 1;
        if(folder.equals("Named_Snaps"))return 2;
        return -1;
    }
    static boolean validPath(String path){
        if(path==null||path.length()>350 || path.indexOf('\\')>=0 || path.indexOf('%')>=0 ||
            path.codePoints().anyMatch(Character::isISOControl))return false;
        int slash=path.indexOf('/');
        return slash>0 && slash==path.lastIndexOf('/') && kind(path.substring(0,slash))>=0 &&
            path.substring(slash+1).length()>4 && path.endsWith(".png") && !path.substring(slash+1).startsWith(".");
    }
    private static String encode(String path){
        try{return new URI(null,null,"/"+path,null).toASCIIString().substring(1);}
        catch(URISyntaxException ex){throw new IllegalArgumentException(ex);}
    }
    static boolean allowed(String url){
        if(url==null || !url.startsWith(MEDIA))return false;
        try{
            String path=new URI(url).getPath();
            int at=path.indexOf("/master/");
            if(at<0)return false;
            path=path.substring(at+8);
            return validPath(path)&&url.equals(MEDIA+encode(path));
        }catch(URISyntaxException | IllegalArgumentException ex){return false;}
    }
    static boolean retailerAttribution(String value){return value!=null && value.startsWith(RETAIL_ATTRIBUTION+"\n");}
}
