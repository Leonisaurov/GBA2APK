package app.gbamaker.maker;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;

public final class MakerUpdatesTest {
    private static int cases;
    private static void assertThat(boolean v,String label){
        cases++;
        if(!v)throw new AssertionError(label);
    }
    private interface Check { void run()throws IOException; }
    private static void rejects(Check c,String label)throws IOException{
        cases++;
        try{c.run();}
        catch(IOException expected){return;}
        throw new AssertionError("expected rejection "+label);
    }
    public static void main(String[] args)throws Exception{
        assertThat(MakerUpdates.compareVersions("0.1.10","0.1.9")>0,"numeric version");
        assertThat(MakerUpdates.compareVersions("0.1.0","1.0.0")<0,"major version");
        assertThat(MakerUpdates.compareVersions("0.0.0","0.0.0")==0,"equality");
        for(String bad:new String[]{"0.01.4","0.1","0.1.4-beta","1.2.3/","99999999999.1.4"})
            assertThat(!MakerUpdates.validVersion(bad),bad);
        URI origin=MakerUpdates.assetUri("maker-v0.1.5","GBA2APK-Maker.apk");
        assertThat(origin.toString().equals("https://github.com/Leonisaurov/GBA2APK_b/releases/download/maker-v0.1.5/GBA2APK-Maker.apk"),"origin");
        rejects(()->MakerUpdates.assetUri("v0.1.5","GBA2APK-Maker.apk"),"AOT tag");
        rejects(()->MakerUpdates.assetUri("maker-v0.1.5-rc.1","GBA2APK-Maker.apk"),"prerelease");
        rejects(()->MakerUpdates.assetUri("maker-v0.1.5","demo.apk"),"unknown asset");
        String path="/github-production-release-asset-2e65be/42/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
        String legit="https://release-assets.githubusercontent.com"+path+"?sv=1&sig=secret";
        URI cdn=MakerUpdates.trustedRedirect(origin,legit);
        assertThat(cdn.toString().equals(legit),"supported CDN");
        assertThat(MakerUpdates.trustedRedirect(cdn,legit).equals(cdn),"same asset reauthorization");
        assertThat(MakerUpdates.trustedRedirect(origin,"https://objects.githubusercontent.com"+path+"?sig=x").getHost().equals("objects.githubusercontent.com"),"legacy supported CDN");
        for(String bad:new String[]{"/downloads/asset","http://release-assets.githubusercontent.com"+path+"?sig=x",
             "https://release-assets.githubusercontent.com.attacker.invalid"+path+"?sig=x",
             "https://attacker.invalid@release-assets.githubusercontent.com"+path+"?sig=x",
             "https://release-assets.githubusercontent.com:444"+path+"?sig=x",
             "https://github.com"+path+"?sig=x","https://release-assets.githubusercontent.com/"+path+"?sig=x",
             "https://release-assets.githubusercontent.com"+path+"?sig=x#fragment",
             "https://release-assets.githubusercontent.com"+path,
             "https://release-assets.githubusercontent.com/other-assets"+path+"?sig=x"})
            rejects(()->MakerUpdates.trustedRedirect(origin,bad),bad);
        rejects(()->MakerUpdates.trustedRedirect(cdn,legit.replace("/42/","/43/")),"switching asset mid-redirect");
        String hash="0123456789ABCDEF0123456789ABCDEF0123456789ABCDEF0123456789ABCDEF";
        assertThat(MakerUpdates.parseDigest("sha256:"+hash).equals(hash.toLowerCase()),"GitHub digest");
        assertThat(MakerUpdates.parseChecksum(hash+"\n").equals(hash.toLowerCase()),"bare checksum");
        assertThat(MakerUpdates.parseChecksum(hash+"  GBA2APK-Maker.apk\r\n").equals(hash.toLowerCase()),"text checksum basename");
        assertThat(MakerUpdates.parseChecksum(hash+" *GBA2APK-Maker.apk").equals(hash.toLowerCase()),"binary checksum basename");
        rejects(()->MakerUpdates.parseDigest("sha1:"+hash),"wrong algorithm");
        rejects(()->MakerUpdates.parseChecksum(hash+"  ../GBA2APK-Maker.apk"),"sibling traversal");
        rejects(()->MakerUpdates.parseChecksum(hash+"  other.apk"),"different checksum asset");
        rejects(()->MakerUpdates.parseChecksum(hash+"\n"+hash),"ambiguous checksum");
        byte[] bytes="some APK bytes".getBytes(StandardCharsets.UTF_8);
        ByteArrayOutputStream result=new ByteArrayOutputStream();
        java.security.MessageDigest sha=MakerUpdates.sha256();
        long count=MakerUpdates.copy(new ByteArrayInputStream(bytes),result,sha,100,bytes.length,System.nanoTime(),10);
        assertThat(count==bytes.length&&Arrays.equals(bytes,result.toByteArray()),"bounded exact bytes");
        assertThat(Arrays.equals(sha.digest(),MakerUpdates.sha256().digest(bytes)),"digest stream");
        rejects(()->MakerUpdates.copy(new ByteArrayInputStream(bytes),new ByteArrayOutputStream(),null,4,-1,System.nanoTime(),10),"absolute bound");
        rejects(()->MakerUpdates.copy(new ByteArrayInputStream(bytes),new ByteArrayOutputStream(),null,99,bytes.length-1,System.nanoTime(),10),"over advertised size");
        rejects(()->MakerUpdates.copy(new ByteArrayInputStream(bytes),new ByteArrayOutputStream(),null,99,bytes.length+1,System.nanoTime(),10),"truncated");
        rejects(()->MakerUpdates.copy(new ByteArrayInputStream(bytes),new ByteArrayOutputStream(),null,99,bytes.length,System.nanoTime()-11_000_000_000L,10),"deadline");
        System.out.println("PASS update policy: "+cases+" checks");
    }
}
