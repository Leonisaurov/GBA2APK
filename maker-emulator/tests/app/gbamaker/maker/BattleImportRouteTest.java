package app.gbamaker.maker;
import java.io.*;
import java.nio.*;
import java.nio.file.*;
import java.security.*;
import java.security.spec.ECGenParameterSpec;
import java.util.*;
import java.util.zip.*;

public class BattleImportRouteTest {
    static void check(boolean x){if(!x)throw new AssertionError();}
    interface IO { void run()throws Exception; }
    static void denied(IO code,String msg)throws Exception {
        try{code.run();}catch(IOException e){check(e.getMessage().contains(msg));return;}
        throw new AssertionError("unexpected success");
    }
    static void bpsNum(ByteArrayOutputStream o,int v){
        for(;;){
            if(v<128){o.write(v|128);return;}
            o.write(v&127);v=(v>>>7)-1;
        }
    }
    static long crc(byte[] b){CRC32 z=new CRC32();z.update(b);return z.getValue();}
    static byte[] sign(KeyPair k,byte[] b)throws Exception {
        Signature s=Signature.getInstance("SHA256withECDSA");s.initSign(k.getPrivate());s.update(b);return s.sign();
    }
    static byte[] hash(byte[] b)throws Exception{return MessageDigest.getInstance("SHA-256").digest(b);}
    static byte[] concat(byte[] a,byte[] b) throws IOException {
        ByteArrayOutputStream o=new ByteArrayOutputStream();o.write(a);o.write(b);return o.toByteArray();
    }
    static byte[] patch(byte[] from,byte[] to,byte[] meta)throws Exception {
        ByteArrayOutputStream o=new ByteArrayOutputStream();
        o.write(new byte[]{'B','P','S','1'}); bpsNum(o,from.length);bpsNum(o,to.length);
        bpsNum(o,meta.length);o.write(meta);
        bpsNum(o,1);o.write(to[0]);bpsNum(o,(to.length-2)<<2);
        ByteBuffer values=ByteBuffer.allocate(8).order(ByteOrder.LITTLE_ENDIAN);
        o.write(values.putInt((int)crc(from)).putInt((int)crc(to)).array());
        o.write(ByteBuffer.allocate(4).order(ByteOrder.LITTLE_ENDIAN).putInt((int)crc(o.toByteArray())).array());
        return o.toByteArray();
    }
    static byte[] tpl()throws Exception {
        ByteArrayOutputStream o=new ByteArrayOutputStream();
        try(ZipOutputStream z=new ZipOutputStream(o)){
            z.putNextEntry(new ZipEntry("AndroidManifest.xml"));
            z.write(new byte[]{3,0,8,0,8,0,0,0});z.closeEntry();
            z.putNextEntry(new ZipEntry("classes.dex"));z.write(new byte[112]);z.closeEntry();
        }
        return o.toByteArray();
    }
    public static void main(String[] args)throws Exception {
        File dir=new File(args[0]), base=new File(dir,"fixture.gba"), bps=new File(dir,"wrong-extension.bin");
        File game=new File(dir,"output.gba");
        byte[] from=new byte[16*1024*1024];from[0xb2]=(byte)0x96;
        byte[] to=from.clone();to[0]=1; Files.write(base.toPath(),from);
        Files.write(bps.toPath(),patch(from,to,new byte[]{'G','C','P','R'}));
        check(BattleImportRoute.select(bps,path->{throw new AssertionError("ABI7 consulted battle assets");})==null);
        Files.write(bps.toPath(),patch(from,to,new byte[0]));
        check(BattleImportRoute.select(bps,path->{throw new AssertionError("ordinary consulted battle");})==null);
        KeyPairGenerator g=KeyPairGenerator.getInstance("EC");g.initialize(new ECGenParameterSpec("secp256r1"));
        KeyPair publisher=g.generateKeyPair(),runtime=g.generateKeyPair();
        byte[] sha=hash(to);
        byte[] signed=ByteBuffer.allocate(64).put(new byte[]{'G','B','A','2','B','T','L',1}).putInt(to.length)
            .put(sha).putInt(3).putLong(0).putLong(0).array();
        byte[] cap=concat(signed,sign(runtime,signed));
        byte[] outer=sign(publisher,PrivateBattleBps.transcript(PrivateBattleBps.layout(bps),hash(from),sha,cap));
        byte[] metadata=ByteBuffer.allocate(6+cap.length+outer.length).putInt(PrivateBattleBps.MAGIC)
            .putShort((short)cap.length).put(cap).put(outer).array();
        Files.write(bps.toPath(),patch(from,to,metadata));
        denied(()->BattleImportRoute.select(bps,path->{throw new FileNotFoundException();}),"no admite");
        byte[] template=tpl();
        byte[] policy=ByteBuffer.allocate(221).put(new byte[]{'G','B','A','B','L','A','1'}).put(publisher.getPublic().getEncoded())
            .put(runtime.getPublic().getEncoded()).put(hash(template)).array();
        BattleImportRoute.Selection lane=BattleImportRoute.select(bps,
            path->new ByteArrayInputStream(BattleImportRoute.POLICY.equals(path)?policy:template));
        check(lane!=null); BpsPatch.apply(base,bps,game);
        PrivateBattleImport.Record admitted=lane.admit(base,bps,game,sha);
        ByteArrayOutputStream result=new ByteArrayOutputStream();
        lane.build(game,dir,result,null,null,null,admitted);
        Set<String> entries=new HashSet<>();
        try(ZipInputStream z=new ZipInputStream(new ByteArrayInputStream(result.toByteArray()))){
            for(ZipEntry e;(e=z.getNextEntry())!=null;)entries.add(e.getName());
        }
        check(entries.contains(TemplateApk.PRIVATE_BATTLE_ENTRY) && !entries.contains(TemplateApk.COOP_PROFILE_ENTRY));
        BattleImportRoute.Selection wrongTpl=BattleImportRoute.select(bps,
            path->new ByteArrayInputStream(BattleImportRoute.POLICY.equals(path)?policy:new byte[]{0}));
        result.reset();
        denied(()->wrongTpl.build(game,dir,result,null,null,null,admitted),"plantilla");
        check(result.size()==0);
        Files.write(game.toPath(),from);
        denied(()->lane.build(game,dir,result,null,null,null,admitted),"plantilla");
        check(result.size()==0);
        Files.write(bps.toPath(),patch(from,to,Arrays.copyOf(metadata,8)));
        check(BattleImportRoute.select(bps,path->new ByteArrayInputStream(policy))!=null);
        denied(()->lane.admit(base,bps,game,sha),"firma válida");
        System.out.println("PASS Maker route: ordinary/GCPR unchanged, padded name ignored, absent opt-in fail-closed; signed 2v2 materializes only with matching stage and template");
    }
}
