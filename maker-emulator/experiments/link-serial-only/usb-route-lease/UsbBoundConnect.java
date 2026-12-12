package com.gitsnup.mgbaandroid;

import java.io.IOException;
import java.util.Objects;
import java.util.concurrent.Executor;
import java.util.function.BooleanSupplier;

/** Lab transport establishment only. A connected socket is not an authorized Link channel. */
final class UsbBoundConnect<N,S extends UsbBoundConnect.Transport> {
    interface Transport {
        void connect(int numericPeer,int port,int timeoutMillis)throws IOException;
        void close()throws IOException;
    }
    interface Binder<N,S> {
        S allocate()throws IOException;
        void bind(N exactNetwork,S socket)throws IOException;
    }
    interface Receipt<S> {
        void established(S ownSocket);
        void failed(IOException failure);
    }
    final class Attempt {
        private UsbRouteLease.Ticket<N> ticket;
        private S socket;
        private boolean retired,started;
        UsbRouteLease.Ticket<N> ticket(){return ticket;}
        synchronized boolean install(S own){
            if(retired||socket!=null)return false;
            socket=own;return true;
        }
        synchronized boolean owns(S own){return !retired&&socket==own;}
        void releaseFailed(S own){
            synchronized(this){
                if(socket!=own)return;
                socket=null;
            }
            close(own);
        }
        void retire(){
            S toClose;
            synchronized(this){
                retired=true;toClose=socket;socket=null;
            }
            close(toClose);
        }
    }
    private final UsbRouteLease<N> lease;
    private final Binder<N,S> binder;
    private final Executor worker,owner;
    UsbBoundConnect(UsbRouteLease<N> lease,Binder<N,S> binder,Executor worker,Executor owner){
        this.lease=Objects.requireNonNull(lease);this.binder=Objects.requireNonNull(binder);
        this.worker=Objects.requireNonNull(worker);this.owner=Objects.requireNonNull(owner);
    }
    Attempt select(N n,UsbRouteLease.Route route,boolean explicitForegroundConsent){
        Attempt a=new Attempt();
        a.ticket=lease.select(n,route,explicitForegroundConsent,a::retire);
        return a.ticket==null?null:a;
    }
    boolean start(Attempt a,int peer,int port,BooleanSupplier consent,Receipt<S> result){
        if(a==null||a.started||port<=0||port>65535||!consent.getAsBoolean()
            ||!lease.ready(a.ticket,a.ticket.network,peer))return false;
        a.started=true;
        try{worker.execute(()->connect(a,peer,port,consent,result));}
        catch(RuntimeException rejected){lease.retire(a.ticket);throw rejected;}
        return true;
    }
    private void connect(Attempt a,int peer,int port,BooleanSupplier consent,Receipt<S> result){
        S own=null;
        try{
            synchronized(a){if(a.retired)return;}
            own=binder.allocate();
            if(own==null)throw new IOException("Binder allocated no socket");
            if(!a.install(own)){close(own);return;}
            binder.bind(a.ticket.network,own); // Never call connect before selected bind succeeds.
            if(!a.owns(own))return;
            own.connect(peer,port,3000);
            final S established=own;
            owner.execute(()->{
                if(!a.owns(established))return;
                if(!consent.getAsBoolean()||!lease.ready(a.ticket,a.ticket.network,peer)){
                    lease.retire(a.ticket);return;
                }
                try{result.established(established);}
                catch(RuntimeException failed){lease.retire(a.ticket);throw failed;}
            });
        }catch(IOException | SecurityException failure){
            final IOException e=failure instanceof IOException?(IOException)failure:new IOException(failure);
            if(own!=null)a.releaseFailed(own);
            try{owner.execute(()->{
                if(!lease.ready(a.ticket,a.ticket.network,peer))return;
                lease.retire(a.ticket);
                result.failed(e);
            });}catch(RuntimeException unavailable){a.retire();}
        }catch(RuntimeException unavailable){a.retire();}
    }
    private void close(S own){
        if(own!=null)try{own.close();}catch(IOException ignored){/* Already retired; never transfer or retry. */}
    }
}
