package com.gba2apk.coop;

import java.io.DataInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;

/** Production trust anchor for optional cartridge co-op profiles. */
public final class CoopTrust {
    private static final String SPKI="3059301306072a8648ce3d020106082a8648ce3d03010703420004539a51ae0dda70624e69cd6de794f5320bee0d8cecbe6f08714b50c70e3cacd9eb2d4a5076c762c4ddf3119c5047d83fd757aa42c7c81700b0c29f2c54e879eb";
    private static final CoopProfile.Verifier VERIFIER=knownKey();
    private static CoopProfile.Verifier knownKey(){
        try{return new CoopProfile.Verifier(hex(SPKI));}
        catch(java.security.GeneralSecurityException ex){throw new AssertionError("Invalid pinned co-op public key",ex);}
    }
    private CoopTrust(){}
    private static byte[] hex(String h){
        byte[] b=new byte[h.length()/2];
        for(int i=0;i<b.length;i++)b[i]=(byte)Integer.parseInt(h.substring(i*2,i*2+2),16);
        return b;
    }
    public static CoopProfile.Verifier verifier(){return VERIFIER;}
    public static byte[] admitBuilt(File patch,byte[] stock,long stockSize,byte[] output,long outputSize)throws IOException{
        // The ordinary Maker patcher already accepts UPS as well as BPS.
        // Only BPS has an enrollment metadata field.
        try(DataInputStream input=new DataInputStream(new FileInputStream(patch))){
            if(input.readInt()!=0x42505331)return null;
        }
        byte[] admitted=VERIFIER.admitBuilt(patch,stock,stockSize,output,outputSize);
        if(admitted!=null&&outputSize!=16L*1024*1024)
            throw new IOException("El perfil cooperativo v4 necesita una ROM de salida de 16 MiB.");
        return admitted;
    }
    public static CoopProfile.VerifiedCoopProfile parseVerified(byte[] record,byte[] actual,long n)throws IOException{
        return VERIFIER.parseVerified(record,actual,n);
    }
}
