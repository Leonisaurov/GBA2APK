import app.gbamaker.maker.BpsPatch;
import com.gba2apk.coop.CoopProfile;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.Base64;

public final class FixtureContract {
    static byte[] hash(byte[] b)throws Exception{return MessageDigest.getInstance("SHA-256").digest(b);}
    public static void main(String[] args)throws Exception{
        int abi=Integer.parseInt(args[1]);
        Path d=Paths.get(args[0]),base=d.resolve("CoopLabCart.gba");
        byte[] src=Files.readAllBytes(base),out=Files.readAllBytes(d.resolve("expected.rom"));
        byte[] profile=Files.readAllBytes(d.resolve("expected.profile"));
        CoopProfile.Verifier trust=new CoopProfile.Verifier(Base64.getDecoder().decode(Files.readAllBytes(d.resolve("lab-spki.b64"))));
        for(int i=0;i<3;i++){
            Path patch=d.resolve(new String[]{"CoopLabPlain.bps","CoopLabSigned.bps","CoopLabBadSignature.bps"}[i]);
            Path actual=d.resolve("applied-"+i);
            BpsPatch.apply(base.toFile(),patch.toFile(),actual.toFile());
            byte[] result=Files.readAllBytes(actual);
            if(!Arrays.equals(out,result))throw new AssertionError("real BPS differs");
            try{
                byte[] record=trust.admitBuilt(patch.toFile(),hash(src),src.length,hash(result),result.length);
                if(i==2||!Arrays.equals(i==0?null:profile,record))throw new AssertionError("unexpected profile admission");
                if(i==1&&trust.parseVerified(record,hash(result),result.length).abi()!=abi)throw new AssertionError("unexpected profile ABI");
            }catch(IOException denied){if(i!=2)throw denied;}
        }
        System.out.println("PASS actual BPS + production CoopProfile: plain absent, signed exact ABI "+abi+", damaged signature refused");
    }
}
