package com.gba2apk.game;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import java.io.Closeable;
import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** Foreground, explicitly started DNS-SD; one operation per object. Call on main thread except connect. */
public final class LanDiscovery implements Closeable {
    public interface Events {
        void onAdvertised(String id);
        void onOffers(List<Offer> offers);
        void onError(String message);
    }
    public interface Resolve {
        void onResolved(InetAddress address,int port);
        void onError(String message);
    }
    public static final class Offer {
        public final String label;
        private final NsdServiceInfo raw;
        private final Network network;
        private Offer(String label,NsdServiceInfo raw,Network network){
            this.label=label;this.raw=raw;this.network=network;
        }
        @Override public String toString(){return label;}
    }
    private final Handler main=new Handler(Looper.getMainLooper());
    private final ConnectivityManager cm;
    private final NsdManager nsd;
    private final WifiManager wifi;
    /** Optional same-package synthetic probe. Normal app does not log endpoints. */
    private final java.util.function.Consumer<String> resolveDiagnostics;
    private final Map<String,Offer> offers=new LinkedHashMap<>();
    private NsdManager.DiscoveryListener browser;
    private NsdManager.RegistrationListener registration;
    private WifiManager.MulticastLock multicast;
    private boolean started,closed,resolving;
    private Network network;
    private static final class Endpoint {
        final Offer offer;
        final InetAddress address;
        final int port;
        Endpoint(Offer offer,InetAddress address,int port){this.offer=offer;this.address=address;this.port=port;}
    }
    private volatile Endpoint endpoint;

    public LanDiscovery(Context context){this(context,null);}
    LanDiscovery(Context context,java.util.function.Consumer<String> resolveDiagnostics){
        this.resolveDiagnostics=resolveDiagnostics;
        Context app=context.getApplicationContext();
        nsd=app.getSystemService(NsdManager.class);
        cm=app.getSystemService(ConnectivityManager.class);
        wifi=app.getSystemService(WifiManager.class);
    }
    /** Local address for the TCP listener, selected without looking at SSID/BSSID. */
    public InetAddress wifiAddress() throws IOException{
        if(network==null)network=chooseWifi();
        LinkProperties lp=cm.getLinkProperties(network);
        if(lp!=null)for(LinkAddress a:lp.getLinkAddresses())if(LanDiscoveryPolicy.local(a.getAddress()))return a.getAddress();
        throw new IOException("Wi-Fi sin dirección IPv4 privada");
    }
    private boolean isWifi(Network n){
        NetworkCapabilities caps=cm==null||n==null?null:cm.getNetworkCapabilities(n);
        return caps!=null&&caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)&&!caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN);
    }
    private Network chooseWifi() throws IOException{
        Network choice=null;
        if(cm!=null)for(Network n:cm.getAllNetworks()){
            if(isWifi(n)){
                if(choice!=null)throw new IOException("Hay varias redes Wi-Fi; no se elige una al azar");
                choice=n;
            }else if(Build.VERSION.SDK_INT<33){
                NetworkCapabilities c=cm.getNetworkCapabilities(n);
                if(c!=null&&(c.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)
                    ||c.hasTransport(NetworkCapabilities.TRANSPORT_USB)||c.hasTransport(NetworkCapabilities.TRANSPORT_VPN)))
                    throw new IOException("Android antiguo no puede limitar el anuncio solo a Wi-Fi con otra red local");
            }
        }
        if(choice==null)throw new IOException("Conéctate primero a la misma red Wi-Fi");
        return choice;
    }
    private boolean peer(Network n,InetAddress remote){
        if(!isWifi(n))return false;
        LinkProperties lp=cm.getLinkProperties(n);
        if(lp!=null)for(LinkAddress a:lp.getLinkAddresses())
            if(LanDiscoveryPolicy.peer(a.getAddress(),a.getPrefixLength(),remote))return true;
        return false;
    }
    private boolean start(Events e){
        if(started||closed)throw new IllegalStateException("Inicia una nueva búsqueda o anuncio");
        started=true;
        try{
            wifiAddress();
            if(!isWifi(network)||nsd==null||wifi==null)throw new IOException("Descubrimiento Wi-Fi no disponible");
            // Necessary on old foreground Android. Release whenever leaving the screen.
            multicast=wifi.createMulticastLock("GBA2APK NSD");
            multicast.setReferenceCounted(false);
            multicast.acquire();
            return true;
        }catch(IOException|RuntimeException failure){failed(e,"Red Wi-Fi o recepción multicast no disponible");return false;}
    }
    public void advertise(int port,final Events e){
        if(!LanDiscoveryPolicy.port(port))throw new IllegalArgumentException("Puerto");
        if(!start(e))return;
        NsdServiceInfo service=new NsdServiceInfo();
        service.setServiceName("GBA2APK-"+UUID.randomUUID().toString().substring(0,8));
        service.setServiceType(LanDiscoveryPolicy.TYPE);service.setPort(port);
        if(Build.VERSION.SDK_INT>=33)service.setNetwork(network);
        registration=new NsdManager.RegistrationListener(){
            @Override public void onServiceRegistered(final NsdServiceInfo info){
                post(new Runnable(){public void run(){
                    if(closed){unregister(LanDiscovery.this.registration);return;}
                    e.onAdvertised(info.getServiceName());
                }});
            }
            @Override public void onRegistrationFailed(NsdServiceInfo info,final int code){error(e,"No se pudo anunciar",code);}
            @Override public void onServiceUnregistered(NsdServiceInfo info){}
            @Override public void onUnregistrationFailed(NsdServiceInfo info,int code){}
        };
        try{nsd.registerService(service,NsdManager.PROTOCOL_DNS_SD,registration);}
        catch(RuntimeException failure){failed(e,"No se pudo anunciar en Wi-Fi");}
    }
    public void browse(final Events e){
        if(!start(e))return;
        browser=new NsdManager.DiscoveryListener(){
            @Override public void onDiscoveryStarted(String type){}
            @Override public void onDiscoveryStopped(String type){}
            @Override public void onStartDiscoveryFailed(String type,int code){error(e,"No se pudo buscar",code);}
            @Override public void onStopDiscoveryFailed(String type,int code){}
            @Override public void onServiceFound(final NsdServiceInfo info){post(new Runnable(){public void run(){found(info,e);}});}
            @Override public void onServiceLost(final NsdServiceInfo info){post(new Runnable(){public void run(){
                if(closed)return;
                String id=LanDiscoveryPolicy.id(info.getServiceType(),info.getServiceName());
                Offer previous=offers.get(id);
                Network reported=reported(info);
                if(previous!=null&&(reported==null||reported.equals(previous.network))){
                    offers.remove(id);
                    Endpoint current=endpoint;
                    if(current!=null&&current.offer==previous)endpoint=null;
                    emit(e);
                }
            }});}
        };
        try{
            if(Build.VERSION.SDK_INT>=33)nsd.discoverServices(LanDiscoveryPolicy.TYPE,NsdManager.PROTOCOL_DNS_SD,network,
                new java.util.concurrent.Executor(){public void execute(Runnable r){post(r);}},browser);
            else nsd.discoverServices(LanDiscoveryPolicy.TYPE,NsdManager.PROTOCOL_DNS_SD,browser);
        }catch(RuntimeException failure){failed(e,"No se pudo buscar partidas Wi-Fi");}
    }
    private static Network reported(NsdServiceInfo info){
        return Build.VERSION.SDK_INT>=33?info.getNetwork():null;
    }
    private void found(NsdServiceInfo info,Events e){
        if(closed||!isWifi(network))return;
        String id=LanDiscoveryPolicy.id(info.getServiceType(),info.getServiceName());
        Network reported=reported(info);
        if(id==null||reported!=null&&!network.equals(reported)||offers.containsKey(id)||offers.size()>=32)return;
        offers.put(id,new Offer(info.getServiceName(),info,network));emit(e);
    }
    private void emit(Events e){e.onOffers(Collections.unmodifiableList(new ArrayList<>(offers.values())));}
    private boolean visible(Offer offer){
        return !closed&&offer!=null&&offers.containsValue(offer)&&isWifi(offer.network);
    }
    /** Resolves only a live handle from this browser, after the user selects it. */
    public void resolve(final Offer offer,final Resolve result){
        if(resolving||!visible(offer)){result.onError("La oferta ya no está disponible");return;}
        resolving=true;endpoint=null;
        try{nsd.resolveService(offer.raw,new NsdManager.ResolveListener(){
            @Override public void onResolveFailed(NsdServiceInfo ignored,final int code){post(new Runnable(){public void run(){
                resolving=false;if(!closed)result.onError("No se pudo resolver ("+code+")");
            }});}
            @Override public void onServiceResolved(final NsdServiceInfo info){post(new Runnable(){public void run(){
                resolving=false;if(closed)return;
                String id=LanDiscoveryPolicy.resolvedId(info.getServiceType(),info.getServiceName());
                Network reported=reported(info);
                InetAddress ip=info.getHost();
                if(!peer(offer.network,ip)&&Build.VERSION.SDK_INT>=34)
                    for(InetAddress a:info.getHostAddresses())if(peer(offer.network,a)){ip=a;break;}
                final boolean stillVisible=visible(offer),typeAndName=id!=null,
                    sameLabel=offer.label.equalsIgnoreCase(info.getServiceName()),
                    sameNetwork=reported==null||offer.network.equals(reported),
                    validPort=LanDiscoveryPolicy.port(info.getPort()),onLink=peer(offer.network,ip);
                if(resolveDiagnostics!=null){
                    LinkProperties lp=cm.getLinkProperties(offer.network);
                    resolveDiagnostics.accept("visible="+stillVisible+" recognized="+typeAndName+
                        " labelMatch="+sameLabel+" networkMatch="+sameNetwork+" portValid="+validPort+" onLink="+onLink+
                        " name="+info.getServiceName()+" type="+info.getServiceType()+
                        " expectedType="+offer.raw.getServiceType()+" selectedNetwork="+offer.network+
                        " reportedNetwork="+reported+" port="+info.getPort()+" legacyHost="+info.getHost()+
                        " allHosts="+(Build.VERSION.SDK_INT>=34?info.getHostAddresses():"unavailable")+
                        " selectedHost="+ip+" localPrefixes="+(lp==null?"unavailable":lp.getLinkAddresses()));
                }
                if(!stillVisible||!typeAndName||!sameLabel||!sameNetwork||!validPort||!onLink){
                    result.onError("La oferta no corresponde a un servidor de esta Wi-Fi");return;
                }
                endpoint=new Endpoint(offer,ip,info.getPort());
                result.onResolved(ip,info.getPort());
            }});}
        });}catch(RuntimeException failure){resolving=false;result.onError("No se pudo resolver la partida");}
    }
    /** Call on the I/O worker; socket binds to the validated Wi-Fi, not the default route. */
    public LinkConnection connect(InetAddress ip,int port,int timeoutMs) throws IOException{
        return connect(ip,port,timeoutMs,null);
    }
    LinkConnection connect(InetAddress ip,int port,int timeoutMs,LinkAttempt attempt) throws IOException{
        Endpoint chosen=endpoint;
        Network selected=chosen==null?null:chosen.offer.network;
        if(chosen==null||!chosen.address.equals(ip)||port!=chosen.port)
            throw new IOException("Falta seleccionar y resolver una oferta Wi-Fi vigente");
        return dial(selected,ip,port,timeoutMs,chosen,attempt);
    }
    /** UI selects this exact Wi-Fi before collecting a manual IPv4 address. */
    LinkConnection connectManual(InetAddress ip,int port,int timeoutMs,LinkAttempt attempt)throws IOException{
        return dial(network,ip,port,timeoutMs,null,attempt);
    }
    private LinkConnection dial(Network selected,InetAddress ip,int port,int timeoutMs,Endpoint chosen,
            LinkAttempt attempt)throws IOException{
        if(timeoutMs<=0||ip==null||!LanDiscoveryPolicy.port(port)||!peer(selected,ip))
            throw new IOException("La dirección no pertenece a esta red Wi-Fi");
        Socket socket=selected.getSocketFactory().createSocket();
        try{
            if(attempt!=null)attempt.own(socket);
            if(chosen!=null&&endpoint!=chosen)
                throw new IOException("La oferta dejó de estar disponible");
            socket.connect(new InetSocketAddress(ip,port),timeoutMs);
            if((chosen!=null&&endpoint!=chosen)||!peer(selected,ip))
                throw new IOException("La red u oferta dejó de estar disponible");
            socket.setTcpNoDelay(true);
            LanDiscoveryPolicy.ApprovalInput approval=attempt==null?null:
                new LanDiscoveryPolicy.ApprovalInput(socket,25000);
            LinkConnection link=LinkConnection.over(approval==null?socket.getInputStream():approval,
                socket.getOutputStream(),socket);
            // UI join waits for a complete consent frame within one absolute deadline.
            if(approval!=null){
                if(!LanDiscoveryPolicy.approved(link.receive()))
                    throw new IOException("El anfitrión no aceptó el enlace");
                approval.admit();
                if(!peer(selected,ip))throw new IOException("La Wi-Fi dejó de estar disponible");
            }
            return link;
        }catch(IOException|RuntimeException failure){
            try{socket.close();}catch(IOException close){failure.addSuppressed(close);}
            throw failure;
        }
    }
    /** UI diagnostic/approval only; never creates an outbound socket. */
    boolean isLocalPeer(InetAddress ip){return peer(network,ip);}
    private void post(Runnable r){main.post(r);}
    private void error(final Events e,final String text,final int code){post(new Runnable(){public void run(){
        if(!closed)failed(e,text+" ("+code+")");
    }});}
    private void failed(Events e,String text){close();e.onError(text);}
    private void unregister(NsdManager.RegistrationListener listener){
        if(listener!=null)try{nsd.unregisterService(listener);}catch(RuntimeException ignored){}
    }
    @Override public void close(){
        if(closed)return;
        closed=true;offers.clear();endpoint=null;
        if(browser!=null)try{nsd.stopServiceDiscovery(browser);}catch(RuntimeException ignored){}
        unregister(registration);
        if(multicast!=null&&multicast.isHeld())multicast.release();
    }
}
