package com.gitsnup.mgbaandroid;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.net.Network;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.widget.ArrayAdapter;
import android.widget.Toast;
import java.security.SecureRandom;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.Predicate;
import java.util.List;
import java.util.function.BooleanSupplier;

/** Foreground-only discovery. It never opens any transport, resolves, or creates an invitation. */
final class DirectLanPresencePanel {
    private static final String TYPE=DirectLanRequest.NSD_TYPE;
    private static final int SCOPE_API=33;
    private static final LanPresence.Row SEARCHING=new LanPresence.Row("","Buscando…",0);
    private final Activity activity;
    private final Network network;
    private final InetAddress address;
    private final Predicate<InetAddress> subnet;
    private final Runnable createInvite;
    private DirectLanTls.AttemptSocket outgoing;
    private int attempt;
    private boolean browsing;
    private final BooleanSupplier stillLocal;
    private final Runnable manualInvite;
    private final Handler handler=new Handler(Looper.getMainLooper());
    private final NsdManager nsd;
    private final LanPresence presence;
    private AlertDialog dialog;
    private Lease lease;
    private long until;
    private final Runnable refresh=this::refresh;

    DirectLanPresencePanel(Activity activity,Network network,InetAddress address,Predicate<InetAddress> subnet,
                           BooleanSupplier stillLocal,Runnable manualInvite,Runnable createInvite){
        this.activity=activity;this.network=network;this.address=address;this.subnet=subnet;
        this.stillLocal=stillLocal;this.manualInvite=manualInvite;this.createInvite=createInvite;
        nsd=(NsdManager)activity.getSystemService(Context.NSD_SERVICE);
        presence=new LanPresence(new LanPresence.Port(){
            @Override public void start(LanPresence.Mode mode,long epoch){
                Lease next=new Lease(epoch);lease=next;
                next.start(mode);
            }
            @Override public void stop(long ignored){
                Lease old=lease;lease=null;if(old!=null)old.stop();
            }
        },SystemClock::elapsedRealtime);
    }
    static boolean supported(){return Build.VERSION.SDK_INT>=SCOPE_API;}

    void show(boolean available){
        if(!supported()||nsd==null||!stillLocal.getAsBoolean()){failed();return;}
        if(available){
            // Use a short per-session random label; never use Android device name, ROM or account.
            String hex=randomId();
            String alias="Jugador "+hex.substring(0,6);
            AlertDialog ask=new AlertDialog.Builder(activity).setTitle("¿Mostrarte en esta red?")
                .setMessage("En esta red aparecerás como "+alias+" por un minuto. No se enviará ninguna invitación.")
                .setNegativeButton("Cancelar",null)
                .setPositiveButton("Disponible",(d,w)->DirectLanInvitationActions.runCurrentDialog(
                    dialog,d,stillLocal,()->start(true,hex,alias))).create();
            mount(ask);return;
        }
        start(false,null,null);
    }
    private void mount(AlertDialog next){
        AlertDialog old=dialog;dialog=next;if(old!=null)old.dismiss();
        next.setOnDismissListener(d->{if(dialog==next)stop();});
        next.show();
    }
    private void start(boolean available,String id,String alias){
        if(!stillLocal.getAsBoolean()){failed();return;}
        AlertDialog.Builder builder=new AlertDialog.Builder(activity)
            .setTitle(available?alias:"Personas disponibles")
            .setNegativeButton("Cerrar",null);
        final ArrayAdapter<LanPresence.Row> choices;
        if(available){
            choices=null;
            builder.setMessage("Visible en esta red por un minuto. Nadie se conecta desde esta pantalla.");
        }else{
            choices=new ArrayAdapter<LanPresence.Row>(activity,android.R.layout.simple_list_item_1){
                @Override public android.view.View getView(int i,android.view.View recycled,android.view.ViewGroup parent){
                    android.view.View view=super.getView(i,recycled,parent);
                    view.setTag(getItem(i));
                    return view;
                }
            };
            choices.add(SEARCHING);
            builder.setAdapter(choices,null);
        }
        AlertDialog next=builder.create();
        browsing=!available;
        mount(next);
        if(!presence.consent(available?LanPresence.Mode.AVAILABLE:LanPresence.Mode.SEARCH,true,true,true)){
            failed();return;
        }
        Lease active=lease;active.displayed=choices;
        try{
            active.listen(available,id,alias);
        }catch(RuntimeException e){failed();return;}
        until=presence.deadline();
        if(choices!=null){
            next.getListView().setOnItemClickListener((p,v,i,k)->{
                if(dialog!=next||lease!=active||i<0||i>=choices.getCount()||v==null)return;
                // A pending tap on an old view is not a choice of whichever
                // other row now occupies that numeric list position.
                LanPresence.Row row=presence.clicked(v.getTag(),choices.getItem(i));
                if(row==null)return;
                browsing=false;
                AlertDialog info=new AlertDialog.Builder(activity).setTitle(row.alias)
                    .setMessage("Nombre sin verificar. Enviar una solicitud no conecta el juego.")
                    .setNegativeButton("Cancelar",null)
                    .setNeutralButton("Pegar invitación",(q,w)->fromPresenceDialog(q,manualInvite))
                    .setPositiveButton("Enviar solicitud",(q,w)->{}).create();
                mount(info);
                // Keep the owning dialog alive until send() replaces it, rather than
                // allowing Android's default button behavior to cancel the operation.
                info.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(vv->{
                    if(dialog==info)send(active,row);
                });
            });
        }
        handler.post(refresh);
    }
    private void redraw(List<LanPresence.Row> rows){
        if(!browsing||dialog==null||lease==null||lease.discovery==null||lease.displayed==null)return;
        ArrayAdapter<LanPresence.Row> adapter=lease.displayed;
        adapter.setNotifyOnChange(false);adapter.clear();
        if(rows.isEmpty())adapter.add(SEARCHING);
        else adapter.addAll(rows);
        adapter.notifyDataSetChanged();
    }
    private void send(Lease current,LanPresence.Row row){
        if(lease!=current)return;
        String id=row.id;
        EndPoint endpoint=current.services.get(id);
        if(!stillLocal.getAsBoolean()||endpoint==null||!presence.selected(row)){failed();return;}
        int ticket=++attempt;
        mount(new AlertDialog.Builder(activity).setTitle("Solicitud de Link")
            .setMessage("Buscando a "+row.alias+" en la red local…").setNegativeButton("Cancelar",null).create());
        try{
            nsd.resolveService(endpoint.service,handler::post,new NsdManager.ResolveListener(){
                @Override public void onResolveFailed(NsdServiceInfo s,int error){
                    if(ticket==attempt&&outgoing==null)failed();
                }
                @Override public void onServiceResolved(NsdServiceInfo s){
                    // The first result owns this resolution. A duplicate
                    // callback must not detach the already cancellable TCP knock.
                    if(ticket!=attempt||outgoing!=null)return;
                    if(lease!=current||!presence.selected(row)||!stillLocal.getAsBoolean()||!network.equals(s.getNetwork())||
                        !endpoint.service.getServiceName().equals(s.getServiceName())||
                        !DirectLanRequest.isOwnServiceType(s.getServiceType())){failed();return;}
                    InetAddress target=s.getHost();
                    if(Build.VERSION.SDK_INT>=34){
                        target=null;
                        for(InetAddress ip:s.getHostAddresses())if(ip instanceof Inet4Address&&subnet.test(ip)){target=ip;break;}
                    }
                    if(!(target instanceof Inet4Address)||!target.isSiteLocalAddress()||target.equals(address)||!subnet.test(target)){failed();return;}
                    if(lease!=current||ticket!=attempt||!presence.selected(row))return;
                    query(current,ticket,target,s.getPort(),id,presence.deadline());
                }
            });
            handler.postDelayed(()->{if(ticket==attempt&&outgoing==null)failed();},4000);
        }catch(RuntimeException failure){failed();}
    }
    private boolean ownsOutgoing(Lease current,int ticket,DirectLanTls.AttemptSocket socket){
        return lease==current&&ticket==attempt&&outgoing==socket;
    }
    private boolean currentSearch(Lease current){
        if(stillLocal.getAsBoolean()&&presence.searching(current.epoch))return true;
        stop();return false;
    }
    private void query(Lease current,int ticket,InetAddress target,int port,String id,long expires){
        DirectLanTls.AttemptSocket open=new DirectLanTls.AttemptSocket();outgoing=open;
        Thread worker=new Thread(()->{
            try{
                int result=DirectLanRequest.send(target,port,id,network.getSocketFactory(),subnet,open,
                    ()->SystemClock.elapsedRealtime()<expires);
                handler.post(()->{
                    if(!ownsOutgoing(current,ticket,open)||!currentSearch(current))return;
                    // The peer may stop advertising after accepting; admission
                    // requires this search window, not continued peer visibility.
                    if(result!=DirectLanRequest.ACCEPT){
                        stop();Toast.makeText(activity,result==DirectLanRequest.BUSY?"Esa persona no está disponible.":"Solicitud no aceptada.",Toast.LENGTH_LONG).show();return;
                    }
                    presence.finishAccepted(current.epoch,LanPresence.Mode.SEARCH,this::stop,()->
                        mount(new AlertDialog.Builder(activity).setTitle("Solicitud aceptada")
                            .setMessage("Pídele su invitación por un canal conocido para verificar con quién te enlazas.")
                            .setNegativeButton("Cerrar",null).setPositiveButton("Pegar invitación",(d,w)->fromPresenceDialog(d,manualInvite)).create()));
                });
            }catch(java.io.IOException|RuntimeException failure){handler.post(()->{if(ownsOutgoing(current,ticket,open)&&currentSearch(current))failed();});}
        },"LinkKnockSend");
        worker.setDaemon(true);worker.start();
    }
    private boolean receiverAvailable(Lease receiver){
        if(!receiver.live())return false;
        if(stillLocal.getAsBoolean()&&presence.available(receiver.epoch))return true;
        stop();return false;
    }
    private boolean receive(Lease receiver,DirectLanRequest.PendingPeer peer)
            throws java.io.IOException,InterruptedException {
        CountDownLatch answer=new CountDownLatch(1);
        AtomicBoolean allow=new AtomicBoolean();
        handler.post(()->{
            if(answer.getCount()==0||!receiverAvailable(receiver)){answer.countDown();return;}
            AlertDialog ask=new AlertDialog.Builder(activity).setTitle("¿Aceptar solicitud de Link?")
                .setMessage("Un dispositivo cercano quiere enlazarse. Aceptar no abre el juego ni comparte una invitación.")
                .setNegativeButton("Rechazar",(d,w)->completeAnswer(receiver,answer,askHolder(receiver),false,allow))
                .setPositiveButton("Aceptar",(d,w)->completeAnswer(receiver,answer,askHolder(receiver),true,allow))
                .setOnCancelListener(d->answer.countDown()).create();
            AlertDialog old=dialog;dialog=ask;if(old!=null)old.dismiss();
            receiver.requestDialog=ask;
            ask.setOnDismissListener(d->answer.countDown());
            ask.show();
        });
        try{return DirectLanRequest.awaitConsent(answer,peer,18000)&&allow.get();}
        finally{answer.countDown();}
    }
    private static AlertDialog askHolder(Lease receiver){return receiver.requestDialog;}
    private void completeAnswer(Lease receiver,CountDownLatch answer,AlertDialog ask,boolean accept,AtomicBoolean allow){
        if(answer.getCount()!=0&&dialog==ask&&receiverAvailable(receiver))
            allow.set(accept);
        answer.countDown();
    }
    private void completed(Lease receiver,boolean accepted){
        if(!receiverAvailable(receiver))return;
        if(!accepted){
            // Declining one request doesn't revoke the original opt-in.
            // Restore the screen without registering again or adding time.
            mount(new AlertDialog.Builder(activity).setTitle(receiver.alias)
                .setMessage("Sigues visible hasta que termine el minuto original. No se creó ninguna invitación.")
                .setNegativeButton("Cerrar",null).create());
            return;
        }
        // The advertisement has ended. Do not let its original expiry
        // close this informational result or continue watching the network.
        presence.finishAccepted(receiver.epoch,LanPresence.Mode.AVAILABLE,this::stop,()->
            mount(new AlertDialog.Builder(activity).setTitle("Solicitud aceptada")
                .setMessage("Crea una invitación y compártela por un canal conocido para establecer el Link seguro.")
                .setNegativeButton("Cerrar",null).setPositiveButton("Crear invitación",(d,w)->fromPresenceDialog(d,createInvite)).create()));
    }
    private void fromPresenceDialog(android.content.DialogInterface clicked,Runnable action){
        // A queued result on an old picker must not start a new manual
        // pairing or expose an invitation after this panel has been retired.
        DirectLanInvitationActions.finishCurrentDialog(dialog,clicked,stillLocal,this::stop,stillLocal,action);
    }
    private void refresh(){
        // Discovery can retire the lease on this same deadline before this runnable.
        if(until!=0&&SystemClock.elapsedRealtime()>=until){stop();return;}
        if(lease==null)return;
        if(!stillLocal.getAsBoolean()){stop();return;}
        handler.postDelayed(refresh,500);
    }
    private void failed(){
        stop();Toast.makeText(activity,"No se pudo usar la búsqueda local. Puedes usar una invitación manual.",Toast.LENGTH_LONG).show();
    }
    void stop(){
        handler.removeCallbacks(refresh);attempt++;until=0;browsing=false;presence.stop();
        DirectLanTls.AttemptSocket socket=outgoing;outgoing=null;if(socket!=null)socket.stop();
        AlertDialog old=dialog;dialog=null;if(old!=null)old.dismiss();
    }
    private static String randomId(){
        char[] out=new char[32];byte[] bytes=new byte[16];new SecureRandom().nextBytes(bytes);
        for(int i=0;i<bytes.length;i++){out[2*i]=Character.forDigit((bytes[i]>>>4)&15,16);out[2*i+1]=Character.forDigit(bytes[i]&15,16);}
        return new String(out);
    }
    private static final class EndPoint { final NsdServiceInfo service; EndPoint(NsdServiceInfo s){service=s;} }
    private final class Lease{
        final long epoch;
        ArrayAdapter<LanPresence.Row> displayed;
        final java.util.Map<String,EndPoint> services=new java.util.HashMap<>();
        NsdManager.DiscoveryListener discovery;
        volatile DirectLanRequest.Host host;
        AlertDialog requestDialog;
        String alias;
        NsdManager.RegistrationListener registration;
        WifiManager.MulticastLock lock;
        boolean registered,discovering;
        Lease(long epoch){this.epoch=epoch;}
        boolean live(){return lease==this;}
        void start(LanPresence.Mode mode){
            WifiManager wifi=(WifiManager)activity.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if(wifi==null)throw new IllegalStateException();
            lock=wifi.createMulticastLock("MakerLanPresence");lock.setReferenceCounted(false);lock.acquire();
        }
        void listen(boolean advertise,String id,String alias){
            if(advertise){
                this.alias=alias;
                try{
                    long end=presence.deadline();
                    host=new DirectLanRequest.Host(address,id,subnet,()->SystemClock.elapsedRealtime()<end,
                        peer->receive(this,peer),ok->handler.post(()->completed(this,ok)));
                }catch(java.io.IOException e){throw new IllegalStateException(e);}
                NsdServiceInfo info=new NsdServiceInfo();info.setNetwork(network);
                info.setServiceType(TYPE); info.setServiceName("p1-"+id+"-"+alias);info.setPort(host.port());
                registration=new NsdManager.RegistrationListener(){
                    @Override public void onServiceRegistered(NsdServiceInfo s){handler.post(()->{registered=true;if(!live())stopRegistration();});}
                    @Override public void onRegistrationFailed(NsdServiceInfo s,int error){handler.post(()->{if(live())failed();});}
                    @Override public void onServiceUnregistered(NsdServiceInfo s){}
                    @Override public void onUnregistrationFailed(NsdServiceInfo s,int error){handler.post(()->retryRegistration());}
                };
                nsd.registerService(info,NsdManager.PROTOCOL_DNS_SD,handler::post,registration);
            }else{
                discovery=new NsdManager.DiscoveryListener(){
                    @Override public void onDiscoveryStarted(String type){discovering=true;if(!live())stopDiscovery();}
                    @Override public void onStartDiscoveryFailed(String type,int error){if(live())failed();}
                    @Override public void onStopDiscoveryFailed(String type,int error){retryDiscovery();}
                    @Override public void onDiscoveryStopped(String type){}
                    @Override public void onServiceFound(NsdServiceInfo s){
                        if(!live()||!network.equals(s.getNetwork())||!DirectLanRequest.isOwnServiceType(s.getServiceType()))return;
                        String name=s.getServiceName();
                        if(name==null||name.length()<38||!name.startsWith("p1-")||name.charAt(35)!='-')return;
                        String id=name.substring(3,35);
                        if(presence.heardUntilLost(epoch,id,name.substring(36))){
                            services.put(id,new EndPoint(s));
                            redraw(presence.visible());
                        }
                    }
                    @Override public void onServiceLost(NsdServiceInfo s){
                        if(!live()||!network.equals(s.getNetwork())||!DirectLanRequest.isOwnServiceType(s.getServiceType()))return;
                        String name=s.getServiceName();
                        if(name==null||name.length()<38||!name.startsWith("p1-")||name.charAt(35)!='-')return;
                        String id=name.substring(3,35);
                        if(presence.lost(epoch,id,name.substring(36))){
                            services.remove(id);
                            redraw(presence.visible());
                        }
                    }
                };
                nsd.discoverServices(TYPE,NsdManager.PROTOCOL_DNS_SD,network,handler::post,discovery);
            }
        }
        int regRetries,discoveryRetries;
        void retryRegistration(){if(regRetries++<2){registered=true;stopRegistration();}}
        void retryDiscovery(){if(discoveryRetries++<2){discovering=true;stopDiscovery();}}
        void stopRegistration(){if(registered){registered=false;try{nsd.unregisterService(registration);}catch(RuntimeException ignored){}}}
        void stopDiscovery(){if(discovering){discovering=false;try{nsd.stopServiceDiscovery(discovery);}catch(RuntimeException ignored){}}}
        void stop(){
            stopDiscovery();stopRegistration();services.clear();
            DirectLanRequest.Host active=host;host=null;if(active!=null)active.close();
            if(lock!=null&&lock.isHeld())lock.release();
        }
    }
}
