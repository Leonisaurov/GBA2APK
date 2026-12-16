package app.gbamaker.maker;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.util.Locale;

/** Cartridge identity is a local hint, not proof of provenance, particularly for ROM hacks. */
final class CoverIdentity {
    private static final String[] STEM={"BPE","BPR","BPG","AXV","AXP"};
    private static final String[] SPANISH={"esmeralda","rojo fuego","verde hoja","rubi","zafiro"};
    private static final String[] ENGLISH={"Emerald","FireRed","LeafGreen","Ruby","Sapphire"};
    private static final int[] COLOR={0xff147d58,0xffa1463a,0xff497d44,0xff923766,0xff335eb4};
    private static final int[] OTHER={0xff427a87,0xff9b5075,0xff6559af,0xff3b765a,0xffa15131,0xff325e96};

    final String code;
    final int revision;
    private final String internalTitle;

    private CoverIdentity(String code,int revision,String internalTitle) {
        this.code=code;this.revision=revision;this.internalTitle=internalTitle;
    }

    static CoverIdentity read(File rom) throws IOException {
        try(InputStream in=new FileInputStream(rom)){return read(in);}
    }

    static CoverIdentity read(InputStream in) throws IOException {
        byte[] header=new byte[0xc0];
        for(int p=0;p<header.length;){
            int n=in.read(header,p,header.length-p);
            if(n<=0)return new CoverIdentity("",-1,"");
            p+=n;
        }
        if((header[0xb2]&255)!=0x96)return new CoverIdentity("",-1,"");
        String code=new String(header,0xac,4,StandardCharsets.US_ASCII);
        if(!code.matches("[A-Z0-9]{4}"))code="";
        String name=new String(header,0xa0,12,StandardCharsets.US_ASCII).replace("\u0000","").trim();
        return new CoverIdentity(code,header[0xbc]&255,name);
    }

    // Called before the consent dialog. Display exactly the proposed query and don't edit after consent.
    String suggestedQuery(String name,boolean patched){
        int family=familyFromName(name);
        if(family<0 && !patched && compact(name).equals(compact(internalTitle)))family=familyFromHeader();
        return family<0?name:"Pokémon "+ENGLISH[family];
    }

    Art art(String name,boolean patched){
        int family=familyFromName(name);
        if(family<0 && !patched && compact(name).equals(compact(internalTitle)))family=familyFromHeader();
        // Artwork uses title lettering in its original script. Keep the
        // separate Latin-only normalization for stock-title matching.
        String folded=Normalizer.normalize(name,Normalizer.Form.NFKD)
            .replaceAll("(?<=[A-Za-z])\\p{M}+","").toUpperCase(Locale.ROOT);
        String clean=Normalizer.normalize(folded,Normalizer.Form.NFC)
            .replaceAll("[^\\p{L}\\p{N}]+"," ").trim();
        String[] words=clean.split(" ",3);
        String letters="G";
        if(!clean.isEmpty()){
            String first=words[0];
            int points=Math.min(2,first.codePointCount(0,first.length()));
            letters=words.length>1
                ?first.substring(0,first.offsetByCodePoints(0,1))+words[1].substring(0,words[1].offsetByCodePoints(0,1))
                :first.substring(0,first.offsetByCodePoints(0,points));
        }
        int seed=(name+"|"+code+"|"+revision).hashCode();
        return new Art(letters,family>=0?COLOR[family]:OTHER[(seed&Integer.MAX_VALUE)%OTHER.length],seed);
    }

    static final class Art {
        final String initials;
        final int color, seed;
        Art(String initials,int color,int seed){this.initials=initials;this.color=color;this.seed=seed;}
    }

    private int familyFromHeader(){
        if(code.length()!=4 || "JEPISDF".indexOf(code.charAt(3))<0)return -1;
        for(int i=0;i<STEM.length;i++)if(code.startsWith(STEM[i]))return i;
        return -1;
    }

    private static int familyFromName(String name){
        String compact=compact(name);
        if(!compact.startsWith("pokemon"))return -1;
        String title=compact.substring(7);
        for(int i=0;i<SPANISH.length;i++){
            String es=compact(SPANISH[i]), en=compact(ENGLISH[i]);
            if(title.equals(es) || title.equals("edicion"+es) || title.equals(en)
                || title.equals(en+"version") || title.equals("version"+en))return i;
        }
        return -1;
    }

    private static String normal(String value){
        return Normalizer.normalize(value==null?"":value,Normalizer.Form.NFKD).toLowerCase(Locale.ROOT)
            .replaceAll("\\p{M}+","").replaceAll("[^a-z0-9]+"," ").trim();
    }

    private static String compact(String value){return normal(value).replace(" ","");}
}
