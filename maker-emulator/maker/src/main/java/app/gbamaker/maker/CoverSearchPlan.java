package app.gbamaker.maker;

import java.text.Normalizer;
import java.util.*;
import java.util.regex.*;

final class CoverSearchPlan {
    static final int PER_QUERY=7, MAX_RESULTS=6;
    private static final String REGION="(?:usa|u\\.s\\.a\\.|united states|europe|europa|eu|spain|españa|japan|japón|france|francia|germany|alemania|deutschland|italy|italia|world|australia|canada|canadá|en|es|fr|de|it|ja|english|español|spanish|japanese)";
    private static final Pattern SUFFIX=Pattern.compile(
        "(?iu)\\s*[\\[(](?:"+REGION+"(?:\\s*[,/]\\s*"+REGION+")*"
        +"|rev(?:ision)?\\.?\\s*\\d+|v(?:er(?:sion)?\\.?)?\\s*\\d+(?:\\.\\d+)*|gba|game boy advance)[\\])]$");
    private static final Pattern VERSION=Pattern.compile("(?iu)\\s*(?:[-–:]\\s*)?(?:v(?:er(?:sion)?\\.?)?|versión|rev(?:ision)?\\.?)\\s*\\d+(?:\\.\\d+)*$");
    private final String[] titles;
    private final String region;

    private CoverSearchPlan(String[] titles,String region){this.titles=titles;this.region=region;}

    private static String withoutSuffix(String userTitle){
        String name=userTitle==null?"":userTitle.trim().replaceFirst("(?i)\\.gba$","");
        for(int attempt=0;attempt<4;attempt++){
            Matcher match=SUFFIX.matcher(name);
            String next=match.find()?name.substring(0,match.start()).trim():VERSION.matcher(name).replaceFirst("").trim();
            if(next.equals(name))break;
            name=next;
        }
        return name;
    }

    static String normalizeTitle(String userTitle){
        return Normalizer.normalize(withoutSuffix(userTitle),Normalizer.Form.NFC)
            .replaceAll("[^\\p{L}\\p{M}\\p{N} .,'’&-]"," ").replaceAll(" +"," ").trim();
    }

    static CoverSearchPlan of(String typed,String canonical){
        String first=normalizeTitle(typed), second=normalizeTitle(canonical);
        // Do not treat local paths/URLs pasted into the field as game titles.
        if(typed==null || typed.indexOf('\\')>=0 || withoutSuffix(typed).contains("/") || typed.contains("://") ||
            !valid(first) || first.contains("..") || first.matches("(?i)([a-f0-9]{32}|[a-f0-9]{40}|[a-f0-9]{64})"))throw new IllegalArgumentException("Escribe solo el título del juego, no una ruta ni un enlace.");
        if(!valid(second) || key(first).equals(key(second)))second=first;
        return new CoverSearchPlan(new String[]{first,second},region(typed));
    }

    int count(){return 2;}
    String preview(){return titles[0].equals(titles[1])?titles[0]:titles[0]+" · "+titles[1];}
    // The visible preview omits region suffixes, but scoring honors them.
    // Normalized titles cannot contain newlines, so this encodes all three fields.
    String comparisonKey(){return titles[0]+"\n"+titles[1]+"\n"+region;}
    String query(int index){
        if(index<0 || index>=count())throw new IndexOutOfBoundsException();
        // CirrusSearch treats quoted phrases as text. normalizeTitle strips any quote-like operators.
        return "\""+titles[index]+"\""+(index==0?" \"Game Boy Advance\" (cover OR boxart OR portada)":"");
    }

    int score(String name,String description){
        String file=key(name), desc=key(description);
        int value=-1;
        for(String title:titles){
            String needle=key(title);
            if(containsPhrase(file,needle))value=Math.max(value,75);
            else if(containsPhrase(desc,needle))value=Math.max(value,24);
        }
        if(value<0)return -1;
        if(file.matches(".*\\b(box front|front cover|cover front|front box|portada frontal|caratula frontal|face avant|titelbild)\\b.*"))value+=50;
        else if(file.matches(".*\\b(boxart|box art|cover|portada|caratula|jaquette|verpackung)\\b.*"))value+=27;
        if(file.matches(".*\\b(back cover|box back|cover back|contraportada|cartucho|cartridge|screenshot|captura|logo|map|mapa)\\b.*"))value-=24;
        if(!region.isEmpty()){
            String match=regionalTerms(region);
            if(!match.isEmpty()&&(file+" "+desc).matches(".*\\b("+match+")\\b.*"))value+=15;
        }
        return Math.max(0,value);
    }

    private static boolean valid(String text){return text.length()>=2 && text.length()<=120 && !key(text).isEmpty();}
    private static boolean containsPhrase(String text,String phrase){return (" "+text+" ").contains(" "+phrase+" ");}
    // Latin accents and width can vary across providers. Marks in other
    // scripts distinguish titles; stripping them would equate e.g. ポ and ホ.
    static String key(String text){
        String folded=Normalizer.normalize(text==null?"":text,Normalizer.Form.NFKD)
            .replaceAll("(?<=[A-Za-z])\\p{M}+","").toLowerCase(Locale.ROOT);
        return Normalizer.normalize(folded,Normalizer.Form.NFC)
            .replaceAll("[^\\p{L}\\p{M}\\p{N}]+"," ").trim();
    }
    private static String regionalTerms(String region){
        switch(region){
            case "es":return "spain|espana|spanish|espanol";
            case "jp":return "japan|japon|japanese";
            case "us":return "usa|united states|north america";
            case "eu":return "eur|europe|europa";
            case "fr":return "france|francia|french|francais|frances";
            case "de":return "germany|alemania|deutschland|german|deutsch|aleman";
            case "it":return "italy|italia|italian|italiano";
            case "au":return "australia|australian";
            case "ca":return "canada|canadian|canadiense";
            default:return "";
        }
    }
    private static String region(String text){
        String raw=text==null?"":text.trim().replaceFirst("(?i)\\.gba$","");
        String suffix=key(raw.substring(withoutSuffix(raw).length()));
        // An explicit suffix outranks a place mentioned in the actual title.
        // Keep title-based inference as a fallback for the older locales.
        for(String code:new String[]{"es","jp","us","eu","fr","de","it","au","ca"}){
            String tag=code.equals("jp")?"|ja":code.matches("es|eu|fr|de|it")?"|"+code:"";
            if(suffix.matches(".*\\b("+regionalTerms(code)+tag+")\\b.*"))return code;
        }
        String value=key(text);
        if(value.matches(".*\\b(spain|espana|spanish|espanol)\\b.*"))return "es";
        if(value.matches(".*\\b(japan|japon|japanese)\\b.*"))return "jp";
        if(value.matches(".*\\b(usa|united states|north america)\\b.*"))return "us";
        if(value.matches(".*\\b(europe|europa)\\b.*"))return "eu";
        return "";
    }
}
