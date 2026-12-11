package app.gbamaker.maker;
import java.io.*;
import java.nio.file.*;
import java.util.zip.*;

/** Verifies generated data and exactly the maker route used by the Android harness. */
public final class FixtureHost {
    public static void main(String[] args)throws Exception {
        Path dir=Paths.get(args[0]), in=dir.resolve("inputs");
        File base=in.resolve("BattleLabCart.gba").toFile();
        File game=dir.resolve("check.gba").toFile(), valid=in.resolve("BattleLabSigned.bps").toFile();
        File bad=in.resolve("BattleLabDenied.bps").toFile();
        BattleImportRoute.Bundled resources=path->Files.newInputStream(
            BattleImportRoute.POLICY.equals(path)?in.resolve("v1.policy"):dir.resolve("template.apk"));
        BpsPatch.apply(base,bad,game); // CRC valid: refusal is specific to the signed wrapper.
        BattleImportRoute.Selection rejected=BattleImportRoute.select(bad,resources);
        try { rejected.admit(base,bad,game,PrivateBattleImport.digest(game)); }
        catch(IOException expected) { rejected=null; }
        if(rejected!=null)throw new AssertionError("damaged signature accepted");
        BpsPatch.apply(base,valid,game);
        BattleImportRoute.Selection accepted=BattleImportRoute.select(valid,resources);
        PrivateBattleImport.Record p=accepted.admit(base,valid,game,PrivateBattleImport.digest(game));
        ByteArrayOutputStream output=new ByteArrayOutputStream();
        accepted.build(game,dir.toFile(),output,b->PackageId.replace(b,"app.gbamaker.game.labfixture","Synthetic verifier"),null,null,p);
        boolean seen=false;
        try(ZipInputStream apk=new ZipInputStream(new ByteArrayInputStream(output.toByteArray()))){
            for(ZipEntry e;(e=apk.getNextEntry())!=null;)
                if(TemplateApk.PRIVATE_BATTLE_ENTRY.equals(e.getName()))seen=true;
        }
        if(!seen)throw new AssertionError("expected fixture capability");
        Files.write(dir.resolve("host-check.apk"),output.toByteArray());
        Files.delete(game.toPath());
        System.out.println("PASS authored one-BPS fixture against exact Maker JVM code: signature refusal, matching template export");
    }
}
