package com.gitsnup.mgbaandroid;

import java.io.*;
import java.net.*;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.Predicate;
import java.util.function.Consumer;
import java.util.function.BooleanSupplier;
import javax.net.SocketFactory;

/** Unauthenticated invitation knock only. Never carries an invite, pin, ROM or game packets. */
final class DirectLanRequest {
    private static final String TYPE_LABEL="_gba2apk-r._tcp";
    static final String NSD_TYPE=TYPE_LABEL+".";
    // Android discovery and resolution can render the same type differently.
    // AOSP NsdServiceTest checks the trailing-dot discovery and leading-dot
    // resolved forms. Do not trim or extract a type from any larger string.
    static boolean isOwnServiceType(String type){
        return NSD_TYPE.equals(type)||TYPE_LABEL.equals(type)||("."+TYPE_LABEL).equals(type);
    }
    static final int VERSION=0x47425231; // GBR1
    static final int ACCEPT=1, DECLINE=0, BUSY=2;
    private static final int MS=2500, ANSWER_MS=22000, NONCE=16;
    interface PendingPeer { void check() throws IOException; }
    interface Consent { boolean ask(PendingPeer peer) throws InterruptedException,IOException; }

    static boolean awaitConsent(CountDownLatch answer,PendingPeer peer,long timeoutMs)
            throws InterruptedException,IOException {
        long deadline=System.nanoTime()+TimeUnit.MILLISECONDS.toNanos(timeoutMs);
        while(answer.getCount()!=0){
            peer.check();
            long left=deadline-System.nanoTime();
            if(left<=0)return false;
            if(answer.await(Math.min(left,TimeUnit.MILLISECONDS.toNanos(100)),TimeUnit.NANOSECONDS))break;
        }
        // An answer and an elapsed wait can become observable together
        // after scheduling delay. The original consent deadline still wins.
        return deadline-System.nanoTime()>0;
    }

    // Each advertisement has a fresh 128-bit id. It identifies a window, not a person.
    static byte[] id(String hex) throws IOException {
        if(hex==null||!hex.matches("[a-f0-9]{32}"))throw new IOException("Id inválido");
        byte[] out=new byte[NONCE];
        for(int i=0;i<out.length;i++)out[i]=(byte)Integer.parseInt(hex.substring(i*2,i*2+2),16);
        return out;
    }

    static final class Host implements Closeable {
        final ServerSocket server;
        private final byte[] expected;
        private final Predicate<InetAddress> local;
        private final Consent consent;
        private final BooleanSupplier windowOpen;
        private final Consumer<Boolean> finish;
        private final ThreadPoolExecutor reads = new ThreadPoolExecutor(2,2,0,TimeUnit.MILLISECONDS,
            new SynchronousQueue<>(), r->{Thread t=new Thread(r,"LinkKnock");t.setDaemon(true);return t;});
        private final Set<Socket> sockets=new HashSet<>();
        private boolean closed, pending, approved;
        // Bound UI prompts even when the host continues to advertise after a rejection.
        private long nextPromptNs;
        Host(InetAddress address,String advertised,Predicate<InetAddress> local,Consent consent,Consumer<Boolean> finish) throws IOException {
            this(address,advertised,local,()->true,consent,finish);
        }
        Host(InetAddress address,String advertised,Predicate<InetAddress> local,
             BooleanSupplier windowOpen,Consent consent,Consumer<Boolean> finish) throws IOException {
            expected=id(advertised);
            this.local=local;this.windowOpen=windowOpen;this.consent=consent;this.finish=finish;
            server=new ServerSocket();
            try{server.bind(new InetSocketAddress(address,0),3);}
            catch(IOException|RuntimeException e){server.close();throw e;}
            Thread acceptor=new Thread(this::listen,"LinkKnockListen");acceptor.setDaemon(true);acceptor.start();
        }
        int port(){return server.getLocalPort();}
        private void listen(){
            while(!server.isClosed()){
                Socket s;
                try{s=server.accept();}
                catch(IOException error){break;}
                synchronized(this){
                    if(closed||!local.test(s.getInetAddress())){quiet(s);continue;}
                    try{sockets.add(s);reads.execute(()->serve(s));}
                    catch(RejectedExecutionException e){sockets.remove(s);quiet(s);}
                }
            }
        }
        private synchronized boolean beginPrompt(){
            long now=System.nanoTime();
            if(closed||!windowOpen.getAsBoolean()||pending||approved||(nextPromptNs!=0&&now-nextPromptNs<0))return false;
            pending=true;return true;
        }
        private void completePrompt(boolean allow){
            // Keep this prompt reserved until its outcome is dispatched.
            // The UI queues that outcome; a later request must not queue a
            // new dialog first and have it dismissed by the old decline.
            // Do not call into the completion sink with the host lock held.
            try{if(active())finish.accept(allow);}
            finally{
                synchronized(this){
                    if(allow&&!closed)approved=true;
                    pending=false;nextPromptNs=System.nanoTime()+TimeUnit.SECONDS.toNanos(2);
                }
            }
        }
        private synchronized boolean active(){return !closed;}
        private void serve(Socket s){
            boolean ownsPrompt=false;
            try{
                byte[] frame=readExact(s,4+2*NONCE,MS);
                java.nio.ByteBuffer wire=java.nio.ByteBuffer.wrap(frame);
                DataOutputStream out=new DataOutputStream(s.getOutputStream());
                byte[] target=new byte[NONCE],serial=new byte[NONCE];
                if(wire.getInt()!=VERSION)return;
                wire.get(target);wire.get(serial);
                if(!MessageDigest.isEqual(expected,target)||!active()||!windowOpen.getAsBoolean())return;
                ownsPrompt=beginPrompt();
                boolean allow=ownsPrompt&&consent.ask(()->{
                    if(!active()||!windowOpen.getAsBoolean()||!waitingForAnswer(s))throw new EOFException();
                });
                if(!active()||!windowOpen.getAsBoolean()||(allow&&!waitingForAnswer(s)))return;
                // The FIN check waits briefly; neither it nor a delayed UI
                // callback may extend the initial opt-in advertisement.
                if(!windowOpen.getAsBoolean())return;
                out.writeInt(VERSION);out.write(serial);out.writeByte(ownsPrompt?(allow?ACCEPT:DECLINE):BUSY);out.flush();
                if(ownsPrompt){ownsPrompt=false;completePrompt(allow);}
            }catch(IOException ignored){}
            catch(InterruptedException interrupted){Thread.currentThread().interrupt();}
            finally{
                try{if(ownsPrompt)completePrompt(false);}
                finally{
                    quiet(s);
                    synchronized(this){sockets.remove(s);}
                }
            }
        }
        // The requester sends exactly one frame and then waits silently.
        // An observable FIN while the human was deciding retires this
        // request as a decline instead of advertising false acceptance.
        private static boolean waitingForAnswer(Socket peer)throws IOException{
            peer.setSoTimeout(1);
            try{peer.getInputStream().read();return false;}
            catch(SocketTimeoutException stillWaiting){return true;}
        }
        @Override public void close(){
            synchronized(this){
                if(closed)return;
                closed=true;
                quiet(server);
                for(Socket s:sockets)quiet(s);
                reads.shutdownNow();
            }
        }
    }

    /** Network thread only; caller already scoped address and requested explicitly. */
    static int send(InetAddress destination,int port,String advertised,SocketFactory factory,
                    Predicate<InetAddress> local,DirectLanTls.AttemptSocket cancel) throws IOException {
        return send(destination,port,advertised,factory,local,cancel,()->true);
    }
    static int send(InetAddress destination,int port,String advertised,SocketFactory factory,
                    Predicate<InetAddress> local,DirectLanTls.AttemptSocket cancel,
                    BooleanSupplier stillFresh) throws IOException {
        byte[] target=id(advertised);
        if(!local.test(destination)||port<1||port>65535)throw new IOException("Fuera de la red local");
        requireFresh(stillFresh);
        Socket owned=factory.createSocket();
        try(Socket socket=owned){
            cancel.register(socket);
            requireFresh(stillFresh);
            socket.connect(new InetSocketAddress(destination,port),MS);
            byte[] serial=new byte[NONCE];new SecureRandom().nextBytes(serial);
            DataOutputStream out=new DataOutputStream(socket.getOutputStream());
            // Socket creation, connect or obtaining the stream may outlive
            // the user's original search. Never send a queued late knock.
            requireFresh(stillFresh);
            out.writeInt(VERSION);out.write(target);out.write(serial);out.flush();
            java.nio.ByteBuffer wire=java.nio.ByteBuffer.wrap(readExact(socket,5+NONCE,ANSWER_MS));
            if(wire.getInt()!=VERSION)throw new IOException("Respuesta inválida");
            byte[] echoed=new byte[NONCE];wire.get(echoed);
            if(!MessageDigest.isEqual(serial,echoed))throw new IOException("Respuesta de otra solicitud");
            int choice=wire.get()&255;
            if(choice>BUSY)throw new IOException("Respuesta inválida");
            // The peer's answer timeout is independent of the local search.
            // A valid response cannot revive a search that ended while waiting.
            requireFresh(stillFresh);
            // Closing the socket cannot revoke bytes already buffered by a
            // read. Resolve the result against the exact cancellation lease.
            if(!cancel.release(socket))throw new IOException("Invitación cerrada");
            return choice;
        }finally{cancel.release(owned);}
    }
    private static void requireFresh(BooleanSupplier stillFresh)throws IOException{
        if(!stillFresh.getAsBoolean())throw new IOException("La búsqueda de Link terminó");
    }
    /** Absolute frame deadline; trickling bytes cannot extend the admission window. */
    static byte[] readExact(Socket socket,int bytes,int timeoutMs) throws IOException {
        byte[] frame=new byte[bytes];
        long end=System.nanoTime()+TimeUnit.MILLISECONDS.toNanos(timeoutMs);
        InputStream input=socket.getInputStream();
        for(int offset=0;offset<bytes;){
            long remaining=end-System.nanoTime();
            if(remaining<=0)throw new SocketTimeoutException();
            socket.setSoTimeout((int)Math.max(1,TimeUnit.NANOSECONDS.toMillis(remaining)));
            int n=input.read(frame,offset,bytes-offset);
            if(n<0)throw new EOFException();
            offset+=n;
        }
        // The final blocking read can cross the absolute frame deadline,
        // even if it ultimately returned enough bytes to decode.
        if(end-System.nanoTime()<=0)throw new SocketTimeoutException();
        return frame;
    }
    private static void quiet(Closeable c){try{c.close();}catch(IOException ignored){}}
}
