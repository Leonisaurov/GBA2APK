package app.gbamaker.maker;

import java.io.DataInputStream;
import java.io.EOFException;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;

final class RomPatches {
    static final long MAX_PATCH_BYTES=128L*1024*1024;

    private RomPatches(){}

    static void apply(File source,File patch,File output) throws IOException {
        int magic;
        try(DataInputStream in=new DataInputStream(new FileInputStream(patch))){
            magic=in.readInt();
        }catch(EOFException ex){throw new IOException("El parche está incompleto.",ex);}
        if(magic==0x42505331) BpsPatch.apply(source,patch,output); // BPS1
        else if(magic==0x55505331) UpsPatch.apply(source,patch,output); // UPS1
        else throw new IOException("Formato de parche no admitido. Elige un parche BPS o UPS.");
    }
}
