package app.gbamaker.maker;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.PublicKey;
import java.security.Signature;
import java.util.Arrays;

/** Private Maker import seam, only for the matching dedicated Player template. */
final class PrivateBattleImport {
    private static final int BODY=64, CART_SIZE=16*1024*1024, ABI=3;
    private static final byte[] MAGIC={'G','B','A','2','B','T','L',1};
    static final class Record {
        private final byte[] signed, outputDigest;
        private Record(byte[] record,byte[] digest){signed=record.clone();outputDigest=digest.clone();}
        byte[] bytes(){return signed.clone();}
        boolean matches(byte[] digest){return MessageDigest.isEqual(outputDigest,digest);}
    }
    private PrivateBattleImport(){}
    static Record verify(final byte[] cap, PublicKey pinnedBattleSigner, byte[] digest, long size)
            throws GeneralSecurityException, IOException {
        if(cap==null || cap.length<BODY+8 || cap.length>BODY+72 || pinnedBattleSigner==null ||
           digest==null || digest.length!=32 || size!=CART_SIZE)
            throw new IOException("Battle capability unavailable");
        byte[] expected=ByteBuffer.allocate(BODY).put(MAGIC).putInt(CART_SIZE)
            .put(digest).putInt(ABI).putLong(0).putLong(0).array();
        if(!MessageDigest.isEqual(expected,Arrays.copyOf(cap,BODY)))
            throw new IOException("Battle capability does not match output");
        Signature sig=Signature.getInstance("SHA256withECDSA");
        sig.initVerify(pinnedBattleSigner); sig.update(expected);
        if(!sig.verify(Arrays.copyOfRange(cap,BODY,cap.length)))
            throw new IOException("Battle signature denied");
        return new Record(cap,digest);
    }

    /** Patch has already been applied by Maker's normal staged patch pipeline. */
    static Record admit(File stagedBase, File stagedBps, File game, byte[] actual,
                        PublicKey pinnedImportSigner, PublicKey pinnedBattleSigner)
            throws IOException, GeneralSecurityException {
        if(pinnedImportSigner==null || pinnedBattleSigner==null ||
           MessageDigest.isEqual(pinnedImportSigner.getEncoded(),pinnedBattleSigner.getEncoded()))
            throw new IOException("Autoridades de combate no válidas.");
        PrivateBattleBps.Layout layout=PrivateBattleBps.layout(stagedBps);
        if(stagedBase.length()!=layout.sourceSize || game.length()!=layout.outputSize)
            throw new IOException("El tamaño de la ROM no coincide con el parche 2v2.");
        byte[] cap=PrivateBattleBps.admit(layout,digest(stagedBase),actual,pinnedImportSigner);
        return verify(cap,pinnedBattleSigner,actual,game.length());
    }
    static byte[] digest(File game)throws IOException,GeneralSecurityException {

        MessageDigest sha=MessageDigest.getInstance("SHA-256");
        try(InputStream in=new FileInputStream(game)){
            byte[] buf=new byte[65536];
            for(int n;(n=in.read(buf))!=-1;) sha.update(buf,0,n);
        }
        return sha.digest();
    }
}
