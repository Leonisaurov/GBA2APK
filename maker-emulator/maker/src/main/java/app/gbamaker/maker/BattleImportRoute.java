package app.gbamaker.maker;

import java.io.*;
import java.security.*;
import java.security.spec.X509EncodedKeySpec;
import java.util.Arrays;

/** Absent from the release's assets: opt-in only via trusted, built-in lab provisioning. */
final class BattleImportRoute {
    static final String POLICY="battle-import-lab/v1.policy";
    static final String TEMPLATE="battle-import-lab/player.apk";
    private static final int POLICY_SIZE=7+91+91+32;
    private static final long TEMPLATE_LIMIT=64L*1024*1024;
    private static final byte[] POLICY_MAGIC={'G','B','A','B','L','A','1'};
    private static final byte[] P256_SPKI={0x30,0x59,0x30,0x13,0x06,0x07,0x2a,(byte)0x86,0x48,(byte)0xce,0x3d,0x02,0x01,
        0x06,0x08,0x2a,(byte)0x86,0x48,(byte)0xce,0x3d,0x03,0x01,0x07,0x03,0x42,0x00,0x04};
    interface Bundled { InputStream open(String path)throws IOException; }
    static final class Selection {
        private final Bundled assets;
        private final PublicKey publisher,runtime;
        private final byte[] templateDigest;
        private Selection(Bundled a,PublicKey p,PublicKey r,byte[] sha) {
            assets=a;publisher=p;runtime=r;templateDigest=sha;
        }
        PrivateBattleImport.Record admit(File base,File patch,File game,byte[] sha)throws IOException {
            try{return PrivateBattleImport.admit(base,patch,game,sha,publisher,runtime);}
            catch(IOException|GeneralSecurityException bad){
                throw new IOException("El parche 2v2 no coincide con esta ROM o no tiene una firma válida.",bad);
            }
        }
        void build(File game, File cache, OutputStream out, TemplateApk.ManifestTransform manifest,
                   byte[] icon,String credit,PrivateBattleImport.Record record)throws IOException {
            if(record==null) throw new IOException("Falta el perfil verificado del parche 2v2.");
            File temp=File.createTempFile("battle-player-",".apk",cache);
            try {
                try(InputStream in=assets.open(TEMPLATE);OutputStream saved=new FileOutputStream(temp)) {
                    byte[] buf=new byte[65536];long bytes=0;
                    for(int n;(n=in.read(buf))!=-1;){
                        if(n==0 || (bytes+=n)>TEMPLATE_LIMIT)throw new IOException("Tamaño de plantilla no válido");
                        saved.write(buf,0,n);
                    }
                }
                if(!record.matches(PrivateBattleImport.digest(game)))
                    throw new IOException("La ROM preparada cambió antes de compilar.");
                if(!MessageDigest.isEqual(templateDigest,PrivateBattleImport.digest(temp)))
                    throw new IOException("Pin de plantilla incorrecto");
                // TemplateApk checks duplicates and keeps ABI7 in its separate slot.
                try(InputStream tpl=new FileInputStream(temp);InputStream rom=new FileInputStream(game)){
                    TemplateApk.materializePrivate(tpl,rom,out,manifest,icon,credit,null,record);
                }
            }catch(IOException|GeneralSecurityException failure){
                throw new IOException("La plantilla verificada para combates 2v2 no está disponible.",failure);
            }finally{temp.delete();}
        }
    }
    private BattleImportRoute(){}
    static Selection select(File patch,Bundled assets)throws IOException {
        if(patch==null || !PrivateBattleBps.tagged(patch))return null;
        try(InputStream raw=assets.open(POLICY);DataInputStream in=new DataInputStream(raw)){
            byte[] policy=new byte[POLICY_SIZE]; in.readFully(policy);
            if(in.read()!=-1 || !Arrays.equals(POLICY_MAGIC,Arrays.copyOf(policy,7)))
                throw new IOException("Formato de política no válido");
            PublicKey publisher=key(Arrays.copyOfRange(policy,7,98)),runtime=key(Arrays.copyOfRange(policy,98,189));
            if(MessageDigest.isEqual(publisher.getEncoded(),runtime.getEncoded()))
                throw new IOException("Se requieren claves independientes");
            return new Selection(assets,publisher,runtime,Arrays.copyOfRange(policy,189,221));
        }catch(IOException|GeneralSecurityException failure){
            throw new IOException("Esta versión de Maker no admite parches de combate 2v2.",failure);
        }
    }
    private static PublicKey key(byte[] spki)throws GeneralSecurityException {
        if(!Arrays.equals(P256_SPKI,Arrays.copyOf(spki,P256_SPKI.length)))
            throw new GeneralSecurityException("Expected P-256 key");
        return KeyFactory.getInstance("EC").generatePublic(new X509EncodedKeySpec(spki));
    }
}
