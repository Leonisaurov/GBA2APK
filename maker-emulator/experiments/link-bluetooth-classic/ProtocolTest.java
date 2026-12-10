package app.gbamaker.bluetoothlab;

import java.io.*;
import java.security.SecureRandom;
import java.util.concurrent.*;

final class ProtocolTest {
    private static ByteArrayInputStream scripted(int command,long nonce,long reply)throws IOException{
        ByteArrayOutputStream data=new ByteArrayOutputStream();DataOutputStream out=new DataOutputStream(data);
        out.writeInt(command);out.writeLong(nonce);out.writeLong(reply);return new ByteArrayInputStream(data.toByteArray());
    }
    private static SecureRandom fixed(long n){return new SecureRandom(){@Override public long nextLong(){return n;}};}
    private static void rejectClient(int prefix,long nonce)throws IOException{
        try{
            ProbeProtocol.client(new DataInputStream(scripted(prefix,nonce,123)),
                new DataOutputStream(new ByteArrayOutputStream()),fixed(456));
            throw new AssertionError("Invalid reply accepted");
        }catch(IOException expected){}
    }
    public static void main(String[] ignored)throws Exception{
        ExecutorService io=Executors.newFixedThreadPool(2,r->{Thread t=new Thread(r);t.setDaemon(true);return t;});
        try(PipedInputStream fromGuest=new PipedInputStream(128);
            PipedInputStream fromHost=new PipedInputStream(128);
            PipedOutputStream toHost=new PipedOutputStream(fromGuest);
            PipedOutputStream toGuest=new PipedOutputStream(fromHost)){
            Future<?> host=io.submit(()->{ProbeProtocol.server(new DataInputStream(fromGuest),new DataOutputStream(toGuest),fixed(71));return null;});
            Future<?> guest=io.submit(()->{ProbeProtocol.client(new DataInputStream(fromHost),new DataOutputStream(toHost),fixed(83));return null;});
            host.get(2,TimeUnit.SECONDS);guest.get(2,TimeUnit.SECONDS);
        }finally{io.shutdownNow();}
        rejectClient(0,456);
        rejectClient(ProbeProtocol.REPLY,457);
        ByteArrayOutputStream bytes=new ByteArrayOutputStream();
        DataOutputStream wrong=new DataOutputStream(bytes);
        wrong.writeInt(ProbeProtocol.HELLO);wrong.writeLong(83);
        wrong.writeInt(ProbeProtocol.ACK);wrong.writeLong(72);
        try{
            ProbeProtocol.server(new DataInputStream(new ByteArrayInputStream(bytes.toByteArray())),
                new DataOutputStream(new ByteArrayOutputStream()),fixed(71));
            throw new AssertionError("Invalid guest ACK accepted");
        }catch(IOException expected){}
        System.out.println("PASS Classic probe transcript and incorrect prefix, nonce, ACK refusals (memory only)");
    }
}
