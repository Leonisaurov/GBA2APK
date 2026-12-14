package com.gitsnup.mgbaandroid;

import java.io.*;
import java.nio.*;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.concurrent.*;
import java.util.function.BooleanSupplier;
import javax.net.ssl.*;

/** One owner per engine. This laboratory wrapper never reads a Socket. */
final class ClassicTlsStream implements Closeable {
    static final byte[] HELLO={0x47,0x42,0x41,0x4c,1};
    private static final int CAP=65536;
    final SSLEngine engine;
    final InputStream in;
    final OutputStream out;
    final Closeable carrier;
    final ByteBuffer encrypted=ByteBuffer.allocate(CAP),clear=ByteBuffer.allocate(CAP);
    private final ByteBuffer tx=ByteBuffer.allocate(CAP);
    private boolean authorized, asyncClaimed;
    ClassicTlsStream(SSLEngine engine,InputStream in,OutputStream out,Closeable carrier){
        this.engine=engine;this.in=in;this.out=out;this.carrier=carrier;
        encrypted.flip();clear.flip();
    }
    void handshake() throws IOException {
        if(asyncClaimed)throw new SSLException("TLS lease was transferred");
        engine.setEnabledProtocols(Arrays.stream(engine.getEnabledProtocols())
            .filter(x->x.equals("TLSv1.3")||x.equals("TLSv1.2")).toArray(String[]::new));
        if(engine.getSession().getPacketBufferSize()>CAP || engine.getSession().getApplicationBufferSize()>CAP)
            throw new SSLException("TLS provider exceeds lab caps");
        engine.beginHandshake();
        handshakeLoop();
    }
    private void handshakeLoop() throws IOException {
        while(true)switch(engine.getHandshakeStatus().name()){
            case "NEED_TASK":
                Runnable task=engine.getDelegatedTask();
                if(task==null)throw new SSLException("TLS task unavailable");
                task.run();
                break;
            case "NEED_WRAP":
                wrap(ByteBuffer.allocate(0));
                break;
            case "NEED_UNWRAP":
            case "NEED_UNWRAP_AGAIN":
                SSLEngineResult h=unwrap();
                if(h.getStatus()==SSLEngineResult.Status.CLOSED)throw new EOFException("TLS closed during handshake");
                break;
            default:return;
        }
    }
    private SSLEngineResult wrap(ByteBuffer data) throws IOException {
        tx.clear();
        SSLEngineResult res=engine.wrap(data,tx);
        if(res.getStatus()!=SSLEngineResult.Status.OK&&res.getStatus()!=SSLEngineResult.Status.CLOSED)
            throw new SSLException("wrap exceeded TLS lab bounds");
        if(tx.position()>0){out.write(tx.array(),0,tx.position());out.flush();}
        return res;
    }
    private SSLEngineResult unwrap() throws IOException {
        for(;;){
            clear.compact();
            SSLEngineResult res=engine.unwrap(encrypted,clear);
            clear.flip();
            if(res.getStatus()==SSLEngineResult.Status.BUFFER_OVERFLOW)
                throw new SSLException("clear buffer limit");
            if(res.getStatus()!=SSLEngineResult.Status.BUFFER_UNDERFLOW)return res;
            encrypted.compact();
            int room=encrypted.remaining();
            if(room==0)throw new SSLException("cipher buffer limit");
            int n=in.read(encrypted.array(),encrypted.position(),room);
            if(n<=0)throw new EOFException("underlying stream ended before TLS close_notify");
            encrypted.position(encrypted.position()+n);
            encrypted.flip();
        }
    }
    private void send(byte[] data) throws IOException {send(data,null);}
    private void send(byte[] data,BooleanSupplier mayPresent) throws IOException {
        ByteBuffer b=ByteBuffer.wrap(data);
        while(b.hasRemaining()){
            handshakeLoop();
            if(mayPresent!=null&&!mayPresent.getAsBoolean())
                throw new SSLException("Bluetooth invitation unavailable");
            SSLEngineResult result=wrap(b);
            if(result.getStatus()==SSLEngineResult.Status.CLOSED)throw new EOFException("TLS closed while sending");
            if(result.bytesConsumed()==0 && result.bytesProduced()==0)throw new SSLException("TLS writer stalled");
        }
    }
    private int receive() throws IOException {
        while(!clear.hasRemaining()){
            handshakeLoop();
            if(clear.hasRemaining())break;
            if(unwrap().getStatus()==SSLEngineResult.Status.CLOSED && !clear.hasRemaining())return -1;
        }
        return Byte.toUnsignedInt(clear.get());
    }
    private byte[] exact(int n) throws IOException {
        byte[] result=new byte[n];
        for(int i=0;i<n;i++){
            int next=receive();
            if(next<0)throw new EOFException("truncated TLS application field");
            result[i]=(byte)next;
        }
        return result;
    }
    private static void validToken(byte[] token){
        if(token.length!=24)throw new IllegalArgumentException("expected one-use 192-bit token");
    }
    void host(byte[] token,BooleanSupplier approve) throws IOException {
        validToken(token);
        byte[] hello=exact(HELLO.length),remote=exact(token.length);
        boolean verified=MessageDigest.isEqual(hello,HELLO)&MessageDigest.isEqual(token,remote);
        Arrays.fill(remote,(byte)0);
        if(!verified)throw new SSLException("wrong invitation");
        if(!approve.getAsBoolean()){send(new byte[]{0});throw new SSLException("not approved");}
        send(new byte[]{1});
        authorized=true;
    }
    void guest(byte[] token,BooleanSupplier mayPresent) throws IOException {
        validToken(token);
        java.util.Objects.requireNonNull(mayPresent);
        send(HELLO,mayPresent);send(token,mayPresent);
        if(receive()!=1)throw new SSLException("host did not approve");
        authorized=true;
    }
    void payload(byte[] data) throws IOException {requireAuthorized();send(data);}
    byte[] payload(int n) throws IOException {
        requireAuthorized();
        if(n<0||n>CAP)throw new IllegalArgumentException("oversize lab payload");
        return exact(n);
    }
    // One-time ownership transition after single-owner invitation handshake.
    // SSLEngine permits one wrapping and one unwrapping thread concurrently.
    // No renegotiation or handshake work is run after the transition: if a
    // provider asks for it, terminate this lease and require fresh consent.
    synchronized void claimAsync() throws SSLException {
        requireAuthorized();
        asyncReady();
        asyncClaimed=true;
    }
    private void asyncReady() throws SSLException {
        if(engine.getHandshakeStatus()!=SSLEngineResult.HandshakeStatus.NOT_HANDSHAKING)
            throw new SSLException("TLS asynchronous lease needs a fresh handshake");
    }
    private void verifyAsync(SSLEngineResult result) throws IOException {
        if(result.getStatus()==SSLEngineResult.Status.CLOSED)throw new EOFException("TLS lease ended");
        if(result.getHandshakeStatus()!=SSLEngineResult.HandshakeStatus.NOT_HANDSHAKING)
            throw new SSLException("TLS asynchronous lease refused renegotiation");
    }
    void writeAsync(byte[] data) throws IOException {
        if(!asyncClaimed)throw new SSLException("TLS lease not claimed");
        ByteBuffer b=ByteBuffer.wrap(data);
        while(b.hasRemaining()){
            asyncReady();
            SSLEngineResult r=wrap(b);
            verifyAsync(r);
            if(r.bytesConsumed()==0 && r.bytesProduced()==0)throw new SSLException("TLS writer stalled");
        }
    }
    byte[] readAsync(int n) throws IOException {
        if(!asyncClaimed || n!=16)throw new SSLException("Not an async serial frame");
        byte[] frame=new byte[n];
        for(int i=0;i<n;i++){
            while(!clear.hasRemaining()){
                asyncReady();
                SSLEngineResult r=unwrap();
                verifyAsync(r);
                if(r.bytesConsumed()==0 && r.bytesProduced()==0 && r.getStatus()==SSLEngineResult.Status.OK)
                    throw new SSLException("TLS reader stalled");
            }
            frame[i]=clear.get();
        }
        return frame;
    }
    void expectEnd() throws IOException {
        requireAuthorized();
        if(receive()!=-1)throw new SSLException("expected authenticated end");
    }
    private void requireAuthorized() throws SSLException {
        if(!authorized||asyncClaimed)throw new SSLException("serial traffic not authorized");
    }
    void shutdown() throws IOException {
        if(asyncClaimed)throw new SSLException("TLS lease was transferred");
        engine.closeOutbound();
        while(!engine.isOutboundDone())wrap(ByteBuffer.allocate(0));
    }
    @Override public void close() throws IOException {carrier.close();}

    /** Cancellation explicitly closes the carrier; interruption alone is not a transport contract. */
    static <T> T bounded(ExecutorService executor,Callable<T> work,Closeable carrier,long ms) throws Exception {
        Future<T> f=executor.submit(work);
        try{return f.get(ms,TimeUnit.MILLISECONDS);}
        catch(TimeoutException | InterruptedException e){
            try{carrier.close();}catch(IOException close){e.addSuppressed(close);}finally{f.cancel(true);}
            if(e instanceof InterruptedException)Thread.currentThread().interrupt();
            throw e;
        }
    }
}
