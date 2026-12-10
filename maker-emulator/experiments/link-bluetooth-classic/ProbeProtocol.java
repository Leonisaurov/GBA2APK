package app.gbamaker.bluetoothlab;

import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.IOException;
import java.security.SecureRandom;

/** Bounded synthetic data over the Android socket. No network or TLS fallback. */
final class ProbeProtocol {
    static final int HELLO=0x42544331, REPLY=0x42544332, ACK=0x42544333;

    static void client(DataInputStream in,DataOutputStream out,SecureRandom random)throws IOException{
        long nonce=random.nextLong();
        out.writeInt(HELLO);out.writeLong(nonce);out.flush();
        if(in.readInt()!=REPLY||in.readLong()!=nonce)throw new IOException("Bad server reply");
        long answer=in.readLong();
        out.writeInt(ACK);out.writeLong(answer);out.flush();
    }

    static void server(DataInputStream in,DataOutputStream out,SecureRandom random)throws IOException{
        if(in.readInt()!=HELLO)throw new IOException("Bad client prefix");
        long nonce=in.readLong(), answer=random.nextLong();
        out.writeInt(REPLY);out.writeLong(nonce);out.writeLong(answer);out.flush();
        if(in.readInt()!=ACK||in.readLong()!=answer)throw new IOException("Bad client ACK");
    }

    private ProbeProtocol(){}
}
