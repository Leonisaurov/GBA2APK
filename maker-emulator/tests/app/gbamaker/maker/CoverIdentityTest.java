package app.gbamaker.maker;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;

public final class CoverIdentityTest {
    private static void yes(boolean value,String message){if(!value)throw new AssertionError(message);}
    private static CoverIdentity header(String title,String code,int rev) throws Exception {
        byte[] header=new byte[192];
        byte[] s=title.getBytes(StandardCharsets.US_ASCII);
        byte[] c=code.getBytes(StandardCharsets.US_ASCII);
        System.arraycopy(s,0,header,0xa0,s.length);
        System.arraycopy(c,0,header,0xac,c.length);
        header[0xb2]=(byte)0x96;
        header[0xbc]=(byte)rev;
        return CoverIdentity.read(new ByteArrayInputStream(header));
    }

    public static void main(String[] args) throws Exception {
        CoverIdentity es=header("POKEMON EMER","BPES",1);
        yes(es.code.equals("BPES")&&es.revision==1,"read exact local GBA code and revision");
        yes(es.suggestedQuery("Pokémon Esmeralda",false).equals("Pokémon Emerald"),"Martín's search proposes canonical alternate title");
        yes(es.suggestedQuery("Pokémon Edición Esmeralda",false).equals("Pokémon Emerald"),"localized edition alias");
        yes(es.suggestedQuery("POKEMON EMER",false).equals("Pokémon Emerald"),"short stock header suggests title");
        yes(es.suggestedQuery("POKEMON EMER",true).equals("POKEMON EMER"),"patched build doesn't assume stock title");
        yes(es.suggestedQuery("Esmeralda Redux",false).equals("Esmeralda Redux"),"modified title preserved");
        yes(es.suggestedQuery("Pokémon Esmeralda Redux",true).equals("Pokémon Esmeralda Redux"),"no fuzzy coercion of hack name");
        CoverIdentity.Art emerald=es.art("Pokémon Esmeralda",false);
        yes(emerald.initials.equals("PE")&&emerald.color==0xff147d58,"always-offline original green theme for exact title");
        yes(es.art("Pokémon Esmeralda",false).seed==emerald.seed,"generated design deterministic");
        yes(header("POKEMON EMER","BPES",2).art("Pokémon Esmeralda",false).seed!=emerald.seed,"revision influences decoration without leaving device");
        yes(es.art("Pokémon Rojo Fuego",false).color!=emerald.color,"other family does not take Emerald palette");
        CoverIdentity homebrew=header("APOTRIS","HOM1",4);
        yes(homebrew.suggestedQuery("Apotris",false).equals("Apotris")&&homebrew.art("Apotris",false).initials.equals("AP"),"unknown game still gets original design");
        yes(homebrew.art("火焔紀行",true).initials.equals("火焔"),"Japanese fallback uses the first two title characters");
        yes(homebrew.art("𐐨𐐩𐐪",true).initials.equals("𐐀𐐁"),"supplementary characters stay intact");
        yes(homebrew.art("⚔",true).initials.equals("G"),"symbol-only titles keep a generic fallback");
        yes(homebrew.art("Ánima Épica",true).initials.equals("AE"),"Spanish accent folding is retained");
        CoverIdentity truncated=CoverIdentity.read(new ByteArrayInputStream(new byte[31]));
        yes(truncated.code.isEmpty()&&truncated.revision==-1&&truncated.art("Pokémon Esmeralda",false).initials.equals("PE"),
            "title-only option survives absent header");
        System.out.println("PASS Pokémon Esmeralda localized lookup, deterministic offline art and general fallback");
    }
}
