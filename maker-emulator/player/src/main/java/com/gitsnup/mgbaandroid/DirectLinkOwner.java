package com.gitsnup.mgbaandroid;

/** The owner never opens sockets, uses filesystem data or waits for a peer.
 * The caller MUST supply an authenticated and user-confirmed peer channel.
 * All methods except status()/running() execute on the Direct core owner. */
final class DirectLinkOwner {
    static final int MODE=0,OFFER=1,ANSWER=2;
    static final int SOLO=-1,PENDING=-2;
    static final int NATIVE_LOCAL=-1,NATIVE_WAIT=-2,NATIVE_YIELD=-3,NATIVE_END=-4,NATIVE_BAD=-5;
    static final long NATIVE_FRAME_END_TAG=1L<<32;
    // Both wire adapters buffer at most 16 inbound events. A reply already in
    // that batch needs a chance before a waiting clock can expire.
    private static final int RX_BATCH=16,MAX_IO=8,MAX_BAD=16,MAX_SLICES=20,STEPS=4096;
    private static final long MY_BUDGET_NS=4_000_000L,WAIT_TIMEOUT_MS=1500L;
    private static final String TRANSPORT_LOST="Se perdió la conexión de Link. Tu partida local continúa.";

    static final class Packet {
        public final int kind,word,baud;
        public final long epoch,round;
        Packet(int kind,long epoch,long round,int word,int baud){
            this.kind=kind;this.epoch=epoch;this.round=round;this.word=word;this.baud=baud;
        }
        boolean valid() {
            if(epoch<=0 || kind<MODE || kind>ANSWER) return false;
            return kind==MODE?round==0 && baud==0 && (word==0 || word==1):
                    round>0 && round<=0xffffffffL && word>=0 && word<=0xffff && baud>=0 && baud<=3;
        }
    }
    interface Channel {
        // Reliable and ordered. Return false if enqueue failed. No blocking.
        boolean send(Packet packet);
        Packet poll();
        boolean isClosed();
        void close(); // schedule transport teardown; don't wait for socket I/O
    }
    interface Core {
        int begin(long core,long generation,int role);
        boolean multi(long core);
        boolean peer(long core,long generation,boolean mode);
        int transfer(long core);
        boolean take(long core,long[] event);
        boolean accept(long core,long generation,Packet packet);
        long work(long core,int keys,int budget,int[] pixels);
        void cancel(long core);
    }

    private final Core api;
    private final long[] event=new long[5];
    private Channel channel;
    private long core,nextNativeGeneration,nativeGeneration,epoch,waitSince=-1;
    private int role,bad,exchange;
    private boolean local,remote,linked,announced,peerLeftDuringClock,nativeAttached;
    private volatile boolean running;
    private volatile String status="Enlace desconectado";
    DirectLinkOwner(){this(DirectLinkNative.API);}
    DirectLinkOwner(Core api){this.api=api;}
    boolean running(){return running;}
    String status(){return status;}

    boolean start(long core,int role,Channel endpoint) {
        return start(core,role,endpoint,()->true,()->{});
    }
    boolean start(long core,int role,Channel endpoint,Runnable onAdmitted) {
        return start(core,role,endpoint,()->true,onAdmitted);
    }
    boolean start(long core,int role,Channel endpoint,java.util.function.BooleanSupplier stillAuthorized,Runnable onAdmitted) {
        if(endpoint==null)return false;
        if(core==0 || role<0 || role>1 || running || endpoint.isClosed()){
            if(endpoint!=channel)endpoint.close();
            return false;
        }
        this.core=core;
        this.role=role;
        channel=endpoint;
        epoch=1;
        if(!beginEpoch())return false;
        // Native admission can outlast the endpoint. A successful native
        // reservation alone must not publish a closed session to the caller.
        if(endpoint.isClosed())return fail(TRANSPORT_LOST);
        // The UI may revoke this exact lease while the native reservation
        // runs, before the player switches its rate, audio, or frame pacing.
        if(!stillAuthorized.getAsBoolean())return fail("Se canceló el inicio de Link");
        // A live consent ticket does not guarantee the I/O worker still
        // has a live transport after that separate authorization check.
        if(endpoint.isClosed())return fail(TRANSPORT_LOST);
        running=true;
        onAdmitted.run();
        return true;
    }
    private boolean beginEpoch() {
        if(nextNativeGeneration==Long.MAX_VALUE)return fail("Se agotó el identificador de enlace");
        nativeGeneration=++nextNativeGeneration;
        int rc=api.begin(core,nativeGeneration,role);
        if(rc!=1) return fail(rc==-1?"Desactiva los trucos antes de enlazar":
            "El juego está ocupado. Vuelve al menú del juego e inténtalo");
        nativeAttached=true;
        linked=remote=announced=peerLeftDuringClock=false;
        bad=exchange=0;
        waitSince=-1;
        status="Ambos: abre el multijugador por cable dentro del juego";
        return true;
    }
    private void releaseNative(){
        // begin may refuse because another owner still holds native link_lock.
        // Only a successful begin grants this object the right to cancel it.
        if(nativeAttached){
            nativeAttached=false;
            api.cancel(core);
        }
    }
    private boolean fail(String why) {
        status=why;
        Channel old=channel;
        channel=null;
        running=false;
        releaseNative();
        core=0;
        if(old!=null)old.close();
        return false;
    }
    void stop(){fail("Enlace desconectado");}
    void stopByUser(){fail("Saliste de Link. Tu partida local continúa.");}
    private boolean send(Packet p) {
        // The receive worker can observe FIN while native yields a packet.
        // Do not hand that packet to a wire already marked dead. The channel
        // still owns the race between the check and the actual enqueue.
        if(channel!=null && channel.isClosed())return fail(TRANSPORT_LOST);
        if(channel!=null && p.valid() && channel.send(p))return true;
        // A failed enqueue can be the first indication that the I/O worker
        // retired the connection. Preserve the disconnect reason; an
        // enqueue rejected by a still-live transport remains a send error.
        if(channel!=null && channel.isClosed())return fail(TRANSPORT_LOST);
        return fail("Se cortó el envío del enlace");
    }
    private boolean mode() {
        boolean present=api.multi(core);
        if(!announced || present!=local) {
            local=present;
            announced=true;
            if(!send(new Packet(MODE,epoch,0,local?1:0,0)))return false;
        }
        if(local && remote && !linked) {
            // Sampling native local mode can outlast the live wire even
            // when there is no changed MODE to send through its own check.
            if(channel.isClosed())return fail(TRANSPORT_LOST);
            boolean peerReady=api.peer(core,nativeGeneration,true);
            if(channel.isClosed())return fail(TRANSPORT_LOST);
            if(!peerReady)return fail("No se pudo iniciar el cable GBA");
            linked=true;
            status="Cable listo: continúa el multijugador del juego";
        }
        return true;
    }
    private boolean nextEpoch() {
        if(epoch==Long.MAX_VALUE)return fail("Se agotó la sesión de enlace");
        // A protocol reentry keeps the existing authorized wire. A cut
        // observed while checking the old clock or releasing its native
        // reservation must not create (or announce) a new epoch on it.
        if(channel.isClosed())return fail(TRANSPORT_LOST);
        releaseNative();
        if(channel.isClosed())return fail(TRANSPORT_LOST);
        ++epoch;
        if(!beginEpoch())return false;
        if(channel.isClosed())return fail(TRANSPORT_LOST);
        return mode();
    }
    private boolean leaveLocalMode() {
        if(!send(new Packet(MODE,epoch,0,0,0)))return false;
        return nextEpoch();
    }
    private boolean recv() {
        if(peerLeftDuringClock)return true;
        for(int n=0;n<RX_BATCH;n++){
            Packet p=channel.poll();
            // A packet already dequeued by the owner is not authority to
            // change the core once the receive worker has observed closure.
            if(channel.isClosed())return fail(TRANSPORT_LOST);
            if(p==null)return true;
            if(!p.valid())return fail("Llegó un paquete de enlace no válido");
            if(p.epoch<epoch)continue;
            if(p.epoch>epoch) {
                if(epoch==Long.MAX_VALUE || p.epoch!=epoch+1 || p.kind!=MODE)
                    return fail("Llegaron rondas de enlace fuera de orden");
                if(!nextEpoch())return false;
            }
            if(p.kind==MODE){
                if(p.word==0 && linked) {
                    if(api.transfer(core)==2) {
                        // Announced exit is ordered after the already accepted
                        // word. Do not cancel a valid clock/IRQ just because
                        // the guest reached its menu ahead of this core.
                        peerLeftDuringClock=true;
                        return true;
                    }
                    if(!nextEpoch())return false;
                    continue;
                }
                remote=p.word==1;
                if(!mode())return false;
                continue;
            }
            boolean accepted=linked && p.kind==(role==0?ANSWER:OFFER) && api.accept(core,nativeGeneration,p);
            // A native round check can return after the reader has retired
            // the wire. Do not report a stale-round limit or publish progress
            // from that closed session.
            if(channel.isClosed())return fail(TRANSPORT_LOST);
            if(!accepted){
                if(++bad>=MAX_BAD)return fail("Demasiados paquetes de cable fuera de ronda");
                continue;
            }
            // Limit an uninterrupted run of rejected serial packets. A
            // valid current-round packet admitted by native demonstrates
            // progress; unrelated MODE repeats do not replenish the budget.
            bad=0;
            // Native may finish this clock and start the next one in the
            // same work slice, returning WAIT without a YIELD or a frame.
            // Only an accepted host answer ends its wait budget.
            if(role==0)waitSince=-1;
            if(exchange++==0)status="Intercambiando datos del cable GBA";
        }
        return true;
    }
    private boolean flush(long nowMs) {
        for(int i=0;i<MAX_IO;i++){
            if(channel.isClosed())return fail(TRANSPORT_LOST);
            boolean taken=api.take(core,event);
            // Even an empty native dequeue may return after the reader
            // published EOF. Keep the copied frame, but retire now.
            if(channel.isClosed())return fail(TRANSPORT_LOST);
            if(!taken)return true;
            if(event[0]!=nativeGeneration || event[2]<0 || event[2]>0xffff ||
               event[3]!=(role==0?OFFER:ANSWER) || event[4]<0 || event[4]>3)
                return fail("Salida de cable GBA no válida");
            if(!send(new Packet((int)event[3],epoch,event[1],(int)event[2],(int)event[4])))return false;
            // The native slice may have produced both the offer and a
            // completed video frame. The deadline starts when the host
            // hands its offer to the wire, not when we next observe WAIT.
            if(role==0 && waitSince<0)waitSince=nowMs;
        }
        return true;
    }
    private boolean flushForClock(long nowMs) {
        // The reader can observe EOF while native accepts an inbound clock.
        // Retire before taking its queued reply: taken is how the guest
        // native state records that its answer left the owner.
        if(channel.isClosed())return fail(TRANSPORT_LOST);
        // A guest reply belongs to the OFFER we already accepted. Native
        // yields without advancing that clock until its queued reply is taken.
        // A host has no such reply, so never send a new offer after peer exit.
        if(peerLeftDuringClock && role!=1)return true;
        if(peerLeftDuringClock){
            int phase=api.transfer(core);
            // This native phase check, not just accept(), can overlap
            // the reader retiring the channel. Leave the reply queued so
            // native cancellation discards it without marking it taken.
            if(channel.isClosed())return fail(TRANSPORT_LOST);
            if(phase!=2)return true;
        }
        return flush(nowMs);
    }
    private int transportLost(int result) {
        fail(TRANSPORT_LOST);
        return result>=0?result:SOLO;
    }
    int render(long player,int keys,int[] argb,long nowMs) {
        if(!running)return SOLO;
        if(player!=core || channel.isClosed())return transportLost(SOLO);
        if(!mode() || !recv() || !flushForClock(nowMs))return SOLO;
        long start=System.nanoTime();
        for(int i=0;i<MAX_SLICES;i++){
            // The I/O worker can see EOF during mode handling or while native
            // code is in a slice. Retire at the first observed boundary, not
            // after the slice budget or another display tick.
            if(channel.isClosed())return transportLost(SOLO);
            long work=api.work(core,keys,STEPS,argb);
            boolean frameEnd=work>=NATIVE_FRAME_END_TAG&&work<=NATIVE_FRAME_END_TAG+Integer.MAX_VALUE;
            int r=work>=Integer.MIN_VALUE&&work<=Integer.MAX_VALUE?(int)work:NATIVE_BAD;
            int endFrame=frameEnd?(int)work:SOLO;
            if(channel.isClosed())return transportLost(frameEnd?endFrame:r);
            if(r==NATIVE_END || frameEnd) {
                boolean leftMode=linked && !api.multi(core);
                // A mode sample after END can race the receive worker.
                // Do not classify an observed transport loss as a game exit.
                if(channel.isClosed())return transportLost(endFrame);
                if(leftMode){
                    boolean renewed=leaveLocalMode();
                    return frameEnd?endFrame:renewed?PENDING:SOLO;
                }
                fail("El cable se interrumpió; la partida local continúa");
                return endFrame;
            }
            if(r==NATIVE_BAD || r==NATIVE_LOCAL || r<NATIVE_BAD) {
                fail("El juego soltó el cable GBA");
                return SOLO;
            }
            if(peerLeftDuringClock) {
                int phase=api.transfer(core);
                // Transfer may return a still-active clock after the reader
                // has seen FIN. Preserve a copied frame but skip mode/queue
                // sampling on the retired wire regardless of clock phase.
                if(channel.isClosed())return transportLost(r);
                if(phase!=2) {
                    // Do not send a fresh offer after the other game has left.
                    // Give the guest at least an ordinary slice to observe the
                    // completed IRQ and payload before changing the mode.
                    if(r>=0) {
                        // FRAME is also an ordinary slice past the completed
                        // IRQ. Publish it once even if the new MODE send fails.
                        nextEpoch();
                        return r;
                    }
                    if(r==NATIVE_YIELD && !nextEpoch())return SOLO;
                    if(r==NATIVE_WAIT) {
                        if(!nextEpoch())return SOLO;
                        return PENDING;
                    }
                }
            }
            // Native has already copied a completed frame. Even if this
            // slice's output cannot be queued, let the caller publish it
            // once instead of falling through to another solo frame.
            if(!mode() || !flushForClock(nowMs))return r>=0?r:SOLO;
            if(r>=0)return r;
            if(r==NATIVE_WAIT){
                if(waitSince>=0 && (nowMs<waitSince || nowMs-waitSince>=WAIT_TIMEOUT_MS)){
                    fail("El cable no respondió; comprueba el resultado dentro del juego");
                    return SOLO;
                }
                return PENDING;
            }
            if(System.nanoTime()-start>=MY_BUDGET_NS)return PENDING;
        }
        return PENDING;
    }
}
