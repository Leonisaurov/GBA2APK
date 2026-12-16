package com.gitsnup.mgbaandroid;

import java.io.*;
import java.net.*;
import java.security.*;
import java.security.cert.*;
import java.util.Arrays;
import java.util.Base64;
import java.util.concurrent.TimeUnit;
import java.util.function.BooleanSupplier;
import java.util.function.Predicate;
import javax.net.SocketFactory;
import javax.net.ssl.*;

/** Manual, single-use, local-IP invitation. This layer does not carry an emulator state. */
final class DirectLanTls {
    private static final byte[] HELLO={'G','B','A','L',1};
    private static final int SECRET=24;
    private static final int CONNECT_MS=7000, APPROVAL_MS=25000;
    private static final SecureRandom RANDOM=new SecureRandom();
    private static final Base64.Encoder ENCODER=Base64.getUrlEncoder().withoutPadding();
    private static final Base64.Decoder DECODER=Base64.getUrlDecoder();
    private static final String VERSION="gbalink1";

    // A successfully authenticated peer may say no or let approval expire.
    // EOF, a bad identity and unexpected reply bytes are not this outcome.
    static final class NotApproved extends IOException {
        NotApproved(){super("Invitación no aprobada");}
    }

    interface PendingPeer { void check() throws IOException; }
    interface PendingApproval { boolean ask(PendingPeer peer) throws IOException; }

    /** Only a peer that completed authentication and approval can reach the game wire. */
    static final class AuthorizedStream implements Closeable {
        private final InputStream input;
        private final OutputStream output;
        private final Closeable transport;
        private AuthorizedStream(InputStream input,OutputStream output,Closeable transport){
            this.input=input;this.output=output;this.transport=transport;
        }
        InputStream input(){return input;}
        OutputStream output(){return output;}
        @Override public void close() throws IOException {transport.close();}
    }

    private static AuthorizedStream authorize(SSLSocket socket) throws IOException {
        try{return new AuthorizedStream(socket.getInputStream(),socket.getOutputStream(),socket);}
        catch(IOException e){try{socket.close();}catch(IOException suppressed){e.addSuppressed(suppressed);}throw e;}
    }

    // Give the entire fixed invitation record one deadline, regardless of
    // how TLS/TCP split its header and token across application reads.
    static void readInvitationWithin(Socket socket,int timeoutMs,byte[]... fields) throws IOException {
        final long end=System.nanoTime()+TimeUnit.MILLISECONDS.toNanos(timeoutMs);
        InputStream input=socket.getInputStream();
        for(byte[] field:fields){
            for(int read=0;read<field.length;){
                long left=end-System.nanoTime();
                if(left<=0)throw new SocketTimeoutException("Invitación incompleta");
                socket.setSoTimeout((int)Math.max(1,TimeUnit.NANOSECONDS.toMillis(left)));
                int count=input.read(field,read,field.length-read);
                if(count<0)throw new EOFException("Invitación incompleta");
                read+=count;
            }
        }
        if(end-System.nanoTime()<=0)throw new SocketTimeoutException("Invitación incompleta");
    }

    static final class Invite {
        final InetAddress addr;
        final int port;
        private final byte[] pin, token;
        Invite(InetAddress addr,int port,byte[] pin,byte[] token){
            this.addr=addr;this.port=port;this.pin=pin.clone();this.token=token.clone();
        }
        String encode(){
            return VERSION+":"+addr.getHostAddress()+":"+port+":"+ENCODER.encodeToString(pin)+":"+ENCODER.encodeToString(token);
        }
    }
    static Invite parse(String text) throws IOException {return parse(text,false);}
    static Invite parse(String text,boolean testLoopback) throws IOException {
        if(text==null||text.length()>156)throw new IOException("Invitación incompleta");
        String[] p=text.trim().split(":",-1);
        if(p.length!=5||!VERSION.equals(p[0])||!p[2].matches("[1-9][0-9]{0,4}")||
           !p[3].matches("[A-Za-z0-9_-]{43}")||!p[4].matches("[A-Za-z0-9_-]{32}"))
            throw new IOException("Invitación inválida");
        try{
            String[] octets=p[1].split("\\.",-1);
            if(octets.length!=4)throw new IOException("La invitación no es una dirección IPv4 local");
            byte[] raw=new byte[4];
            for(int i=0;i<4;i++){
                if(!octets[i].matches("0|[1-9][0-9]{0,2}"))throw new IOException("Dirección inválida");
                int b=Integer.parseInt(octets[i]);
                if(b>255)throw new IOException("Dirección inválida");
                raw[i]=(byte)b;
            }
            InetAddress a=InetAddress.getByAddress(raw);
            int port=Integer.parseInt(p[2]);
            byte[] pin=DECODER.decode(p[3]),token=DECODER.decode(p[4]);
            if(!local(a,testLoopback)||port>65535||pin.length!=32||token.length!=SECRET||
               !p[3].equals(ENCODER.encodeToString(pin))||!p[4].equals(ENCODER.encodeToString(token)))
                throw new IOException("La invitación no apunta a una red local");
            return new Invite(a,port,pin,token);
        }catch(IllegalArgumentException ex){throw new IOException("Invitación inválida",ex);}
    }
    private static boolean local(InetAddress a,boolean testLoopback){
        return a instanceof Inet4Address&&(a.isSiteLocalAddress()||a.isLinkLocalAddress()||
            (testLoopback&&a.isLoopbackAddress()));
    }
    static Host host(InetAddress addr,KeyManager[] managers,X509Certificate certificate)
        throws GeneralSecurityException,IOException {
        return new Host(addr,managers,certificate,false);
    }
    static final class Host implements Closeable {
        final Invite invite;
        private final SSLServerSocket server;
        private final boolean testLoopback;
        private volatile SSLSocket inFlight;
        private boolean used,closed;
        Host(InetAddress addr,KeyManager[] keys,X509Certificate cert,boolean testLoopback)
            throws GeneralSecurityException,IOException {
            if(!local(addr,testLoopback))throw new IOException("Selecciona una red local IPv4");
            this.testLoopback=testLoopback;
            SSLContext ctx=SSLContext.getInstance("TLS");
            ctx.init(keys,null,RANDOM);
            byte[] pin=MessageDigest.getInstance("SHA-256").digest(cert.getEncoded());
            byte[] token=new byte[SECRET];RANDOM.nextBytes(token);
            server=(SSLServerSocket)ctx.getServerSocketFactory().createServerSocket();
            try{
                server.setEnabledProtocols(strongProtocols(server.getSupportedProtocols()));
                server.bind(new InetSocketAddress(addr,0),1);
                server.setSoTimeout(90000);
                invite=new Invite(addr,server.getLocalPort(),pin,token);
            }catch(IOException|RuntimeException e){server.close();throw e;}
            finally{Arrays.fill(token,(byte)0);}
        }
        AuthorizedStream acceptChannel(BooleanSupplier approve) throws IOException {
            return acceptChannel(a->true,approve);
        }
        AuthorizedStream acceptChannel(Predicate<InetAddress> permitAddress,BooleanSupplier approve) throws IOException {
            return authorize(accept(permitAddress,approve));
        }
        AuthorizedStream acceptChannelWhileConnected(Predicate<InetAddress> permitAddress,
                                                       PendingApproval approve) throws IOException {
            return authorize(accept(permitAddress,approve,true));
        }
        private void checkPending(SSLSocket socket) throws IOException {
            synchronized(this){if(closed)throw new IOException("Invitación cerrada");}
            socket.setSoTimeout(25);
            // Before consent the guest waits for one decision byte; any data, EOF
            // or a failed TLS read retires this exact, single-use invitation.
            try{
                socket.getInputStream().read();
                throw new EOFException("El invitado ya no espera la aprobación");
            }catch(SocketTimeoutException stillWaiting){}
        }
        // Network thread only. Caller explicitly approves matching invite on host.
        SSLSocket accept(BooleanSupplier approve) throws IOException {return accept(a->true,approve);}
        SSLSocket accept(Predicate<InetAddress> permitAddress,BooleanSupplier approve) throws IOException {
            return accept(permitAddress,peer->approve.getAsBoolean(),false);
        }
        private SSLSocket accept(Predicate<InetAddress> permitAddress,PendingApproval approve,
                                 boolean checkConnected) throws IOException {
            synchronized(this){
                if(used||closed)throw new IOException("Invitación cerrada");
                used=true;
            }
            SSLSocket socket=null;
            boolean handoff=false;
            try{
                socket=(SSLSocket)server.accept();
                synchronized(this){
                    if(closed)throw new IOException("Invitación cerrada");
                    inFlight=socket;
                }
                if(!local(socket.getInetAddress(),testLoopback))throw new IOException("Invitación solo local");
                if(!permitAddress.test(socket.getInetAddress()))throw new IOException("Invitación fuera de la subred");
                socket.setSoTimeout(CONNECT_MS);
                socket.setTcpNoDelay(true);
                socket.startHandshake();
                DataOutputStream out=new DataOutputStream(socket.getOutputStream());
                byte[] h=new byte[HELLO.length],t=new byte[SECRET];
                try{
                    readInvitationWithin(socket,CONNECT_MS,h,t);
                    if(!(MessageDigest.isEqual(h,HELLO)&MessageDigest.isEqual(t,invite.token)))
                        throw new IOException("Invitación equivocada");
                }finally{Arrays.fill(t,(byte)0);}
                SSLSocket candidate=socket;
                PendingPeer pending=()->checkPending(candidate);
                if(!approve.ask(pending)){
                    out.write(0);out.flush();
                    throw new NotApproved();
                }
                if(checkConnected)pending.check();
                out.write(1);out.flush();socket.setSoTimeout(0);
                synchronized(this){
                    if(closed)throw new IOException("Invitación cerrada");
                    handoff=true;inFlight=null;
                }
                return socket;
            }finally{
                server.close();
                // Keep cancellation effective after accept, without closing a handed-off socket.
                inFlight=null;
                if(!handoff&&socket!=null)socket.close();
            }
        }
        @Override public void close() throws IOException {
            SSLSocket socket;
            synchronized(this){closed=true;socket=inFlight;}
            try{server.close();}finally{if(socket!=null)socket.close();}
        }
    }
    /** Owns only one attempt's outgoing socket until authenticated handoff. */
    static final class AttemptSocket {
        private Socket socket;
        private boolean stopped;

        synchronized void register(Socket next) throws IOException {
            if(stopped||socket!=null) {
                close(next);
                throw new IOException("Invitación cerrada");
            }
            socket=next;
        }

        synchronized void release() { socket=null; }

        // Retire only this exact lease; false means it was stopped or never owned.
        synchronized boolean release(Socket expected) {
            if(socket!=expected)return false;
            socket=null;
            return true;
        }

        void stop() {
            Socket current;
            synchronized(this) {
                stopped=true;
                current=socket;
                socket=null;
            }
            close(current);
        }

        private static void close(Closeable item) {
            if(item!=null)try { item.close(); } catch(IOException ignored) {}
        }
    }

    static AuthorizedStream joinChannel(Invite invite) throws GeneralSecurityException,IOException {
        return authorize(join(invite));
    }
    static AuthorizedStream joinChannel(Invite invite,SocketFactory network,AttemptSocket cancellation)
        throws GeneralSecurityException,IOException {
        return authorize(join(invite,network,cancellation));
    }
    static SSLSocket join(Invite invite) throws GeneralSecurityException,IOException {
        return join(invite,SocketFactory.getDefault());
    }
    static SSLSocket join(Invite invite,SocketFactory localNetwork) throws GeneralSecurityException,IOException {
        return join(invite,localNetwork,null);
    }
    static SSLSocket join(Invite invite,SocketFactory localNetwork,AttemptSocket cancellation)
        throws GeneralSecurityException,IOException {
        SSLContext ctx=SSLContext.getInstance("TLS");
        ctx.init(null,new TrustManager[]{new ExactPeer(invite.pin)},RANDOM);
        Socket tcp=localNetwork.createSocket();
        SSLSocket socket=null;
        boolean ok=false;
        try{
            if(cancellation!=null)cancellation.register(tcp);
            tcp.connect(new InetSocketAddress(invite.addr,invite.port),CONNECT_MS);
            socket=(SSLSocket)ctx.getSocketFactory().createSocket(tcp,invite.addr.getHostAddress(),invite.port,true);
            socket.setEnabledProtocols(strongProtocols(socket.getSupportedProtocols()));
            socket.setSoTimeout(CONNECT_MS);socket.setTcpNoDelay(true);socket.startHandshake();
            DataOutputStream out=new DataOutputStream(socket.getOutputStream());
            out.write(HELLO);out.write(invite.token);out.flush();
            socket.setSoTimeout(APPROVAL_MS);
            int decision=socket.getInputStream().read();
            if(decision==0)throw new NotApproved();
            if(decision!=1)throw new IOException("El anfitrión no aceptó la conexión");
            socket.setSoTimeout(0);ok=true;return socket;
        }finally{
            if(!ok){
                try{if(socket!=null)socket.close();}
                finally{
                    try{tcp.close();}
                    finally{
                        // Retire only the failed attempt's raw transport.
                        // Success stays cancellable up to the UI handoff.
                        if(cancellation!=null)cancellation.release(tcp);
                    }
                }
            }
        }
    }
    private static String[] strongProtocols(String[] supported){
        return Arrays.stream(supported).filter(x->x.equals("TLSv1.3")||x.equals("TLSv1.2")).toArray(String[]::new);
    }
    private static final class ExactPeer implements X509TrustManager {
        final byte[] expected;
        ExactPeer(byte[] expected){this.expected=expected.clone();}
        @Override public void checkServerTrusted(X509Certificate[] c,String type) throws CertificateException{
            if(c==null||c.length!=1)throw new CertificateException("Se esperaba un único certificado local");
            try{
                c[0].checkValidity();
                byte[] actual=MessageDigest.getInstance("SHA-256").digest(c[0].getEncoded());
                if(!MessageDigest.isEqual(actual,expected))throw new CertificateException("El anfitrión no coincide");
            }catch(GeneralSecurityException ex){throw new CertificateException(ex);}
        }
        @Override public void checkClientTrusted(X509Certificate[] c,String type) throws CertificateException {
            throw new CertificateException("La invitación autentica al invitado");
        }
        @Override public X509Certificate[] getAcceptedIssuers(){return new X509Certificate[0];}
    }
}
