package com.gitsnup.mgbaandroid;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.DialogInterface;
import android.net.*;
import android.text.InputType;
import android.widget.EditText;
import android.widget.Toast;
import java.net.*;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.*;
import java.util.function.BooleanSupplier;

/** Foreground, explicitly confirmed manual LAN pairing. Explicit opt-in presence is separate from pairing. */
final class DirectLanPanel {
    interface Peer {
        void paired(int role,DirectLanWire wire,java.util.function.Consumer<String> result);
        void stopped();
        boolean leftByUser();
    }
    private final Activity activity;
    private final Peer peer;
    private final BooleanSupplier permitted;
    private final Runnable disable;
    private final ThreadPoolExecutor work=new ThreadPoolExecutor(1,1,0,TimeUnit.MILLISECONDS,
        new ArrayBlockingQueue<>(1),r->background("MakerLanPair",r));
    private Attempt attempt;
    private DirectLanWire channel;
    private DirectLanAdmissionReceipt admission;
    private AlertDialog dialog;
    private DirectLanPresencePanel presencePanel;

    private static final class Local {
        final Network net;final InetAddress address; final int prefix;
        Local(Network n,InetAddress a,int p){net=n;address=a;prefix=p;}
        boolean reaches(InetAddress other){return DirectLanOptIn.sameSubnet(address,prefix,other);}
    }
    private static final class Attempt {
        volatile boolean cancelled;
        volatile DirectLanTls.Host host;
        volatile DirectLanWire wire;
        final DirectLanTls.AttemptSocket guest=new DirectLanTls.AttemptSocket();
        final DirectLanInvitationActions.Approval approval=new DirectLanInvitationActions.Approval();
        final DirectLanInvitationActions.WorkSlot work;
        Attempt(ThreadPoolExecutor executor){work=new DirectLanInvitationActions.WorkSlot(executor);}
        void stop(){
            cancelled=true;work.cancel();approval.cancel();guest.stop();
            DirectLanWire w=wire;
            if(w!=null)w.close();
            DirectLanTls.Host h=host;
            if(h!=null)background("MakerLanCancel",()->{try{h.close();}catch(Exception ignored){}}).start();
        }
    }
    DirectLanPanel(Activity a,Peer p,BooleanSupplier allow,Runnable revoke){
        activity=a;peer=p;permitted=allow;disable=revoke;
    }
    private static Thread background(String name,Runnable r){
        Thread t=new Thread(r,name);t.setDaemon(true);return t;
    }
    private void dismiss(){
        AlertDialog retired=dialog;dialog=null;
        if(retired!=null)retired.dismiss();
    }
    private void show(AlertDialog d){dismiss();dialog=d;d.show();}
    private void showIdle(AlertDialog d){
        d.setOnDismissListener(closed->{if(dialog==closed)dialog=null;});
        show(d);
    }
    private void toast(String text){Toast.makeText(activity,text,Toast.LENGTH_LONG).show();}
    private boolean foreground(){return permitted.getAsBoolean()&&!activity.isDestroyed()&&!activity.isFinishing();}
    private boolean idle(){return attempt==null&&channel==null&&foreground();}
    private boolean current(Attempt p){return attempt==p&&!p.cancelled&&foreground();}
    private void fromIdleDialog(DialogInterface prompting,Local selected,Runnable action){
        // Button callbacks may arrive after Android visually hides the dialog.
        // Retire the exact owner before invoking actions or looking up a network.
        DirectLanInvitationActions.finishCurrentDialog(dialog,prompting,this::idle,this::dismiss,()->{
            if(dialog!=null||!idle())return false;
            if(selected!=null&&!networkStillSelected(selected)){networkChanged();return false;}
            return true;
        },action);
    }
    private void cancelIdleDialog(DialogInterface prompting){
        DirectLanInvitationActions.runCurrentDialog(dialog,prompting,this::idle,this::dismiss);
    }
    private List<Local> networks(){
        ArrayList<Local> list=new ArrayList<>();
        ConnectivityManager cm=(ConnectivityManager)activity.getSystemService(Context.CONNECTIVITY_SERVICE);
        if(cm==null)return list;
        for(Network n:cm.getAllNetworks()){
            NetworkCapabilities c=cm.getNetworkCapabilities(n);
            if(c==null||!c.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)||
                c.hasTransport(NetworkCapabilities.TRANSPORT_VPN))continue;
            LinkProperties p=cm.getLinkProperties(n);if(p==null)continue;
            for(LinkAddress a:p.getLinkAddresses()){
                InetAddress ip=a.getAddress();
                int prefix=a.getPrefixLength();
                if(ip instanceof Inet4Address&&ip.isSiteLocalAddress()&&prefix>0&&prefix<=32)
                    list.add(new Local(n,ip,prefix));
            }
        }
        return list;
    }
    private boolean networkStillSelected(Local selected){
        for(Local now:networks())
            if(DirectLanOptIn.sameEndpoint(selected.net,selected.address,selected.prefix,
                                           now.net,now.address,now.prefix))return true;
        return false;
    }
    private void networkChanged(){toast("Cambió la red Wi‑Fi. Vuelve a elegirla.");}
    // Check scope before looking at a network, so a late callback never stops its replacement.
    private boolean currentOnNetwork(Attempt p,Local local){
        if(!current(p))return false;
        if(networkStillSelected(local))return true;
        stop();networkChanged();return false;
    }
    void showMenu(){
        if(!foreground())return;
        if(channel!=null&&channel.isClosed()){
            // Retire only the stale presentation. The core owner keeps its
            // ticket and observes the already-published transport loss.
            channel=null;admission=null;dismiss();
        }
        if(channel!=null||attempt!=null){
            DirectLanWire shownWire=channel;
            Attempt shownAttempt=attempt;
            show(new AlertDialog.Builder(activity).setTitle("Cable Link")
                .setMessage(admission==null||!admission.ready()?"Emparejamiento pendiente.":"Canal cifrado listo. Entra al modo Link de ambos juegos.")
                .setNeutralButton("Desactivar Link",(d,w)->{
                    if(currentStatus(d,shownAttempt,shownWire))disable.run();
                })
                .setNegativeButton("Volver",null).setPositiveButton("Desconectar",(d,w)->{
                    if(currentStatus(d,shownAttempt,shownWire))stop(true);
                }).create());
            return;
        }
        if(DirectLanPresencePanel.supported()){
            showIdle(new AlertDialog.Builder(activity).setTitle("Cable Link por red local")
                .setItems(new String[]{"Buscar personas","Mostrarme disponible","Crear invitación","Pegar invitación"},(d,i)->
                    fromIdleDialog(d,null,()->{
                        if(i<2)openPresence(i==1);
                        else selectNetwork(i==2);
                    })).setNegativeButton("Volver",(d,w)->cancelIdleDialog(d))
                .setOnCancelListener(this::cancelIdleDialog)
                .setNeutralButton("Desactivar Link",(d,w)->fromIdleDialog(d,null,disable)).create());
            return;
        }
        showIdle(new AlertDialog.Builder(activity).setTitle("Cable Link por red local")
            .setMessage("Conecta ambos Android a la misma red. Solo se comunican las señales del cable GBA y los datos que el propio juego envía por ese cable.")
            .setNeutralButton("Desactivar Link",(d,w)->fromIdleDialog(d,null,disable))
            .setOnCancelListener(this::cancelIdleDialog)
            .setNegativeButton("Pegar invitación",(d,w)->fromIdleDialog(d,null,()->selectNetwork(false)))
            .setPositiveButton("Crear invitación",(d,w)->fromIdleDialog(d,null,()->selectNetwork(true))).create());
    }
    private void openPresence(boolean available){
        if(!idle())return;
        List<Local> wifi=networks();
        // Never advertise/browse on an ambiguous or non-Wi-Fi network.
        if(wifi.size()!=1){toast("Se requiere una sola conexión Wi‑Fi local para buscar. Puedes usar una invitación manual.");return;}
        Local local=wifi.get(0);
        if(presencePanel!=null)presencePanel.stop();
        presencePanel=new DirectLanPresencePanel(activity,local.net,local.address,local::reaches,()->{
            if(!permitted.getAsBoolean()||activity.isDestroyed()||activity.isFinishing())return false;
            return networkStillSelected(local);
        },()->selectNetwork(false),()->selectNetwork(true));
        presencePanel.show(available);
    }
    private void selectNetwork(boolean host){
        if(!idle())return;
        List<Local> local=networks();
        if(local.isEmpty()){toast("No encontré una red Wi‑Fi local IPv4");return;}
        if(local.size()==1){pick(local.get(0),host);return;}
        String[] choices=new String[local.size()];
        for(int i=0;i<choices.length;i++)choices[i]=local.get(i).address.getHostAddress();
        showIdle(new AlertDialog.Builder(activity).setTitle("Elige la IP de tu red local")
            .setItems(choices,(d,i)->fromIdleDialog(d,null,()->{
                if(i<0||i>=local.size())return;
                Local selected=local.get(i);
                if(!networkStillSelected(selected)){networkChanged();return;}
                pick(selected,host);
            })).setNegativeButton("Volver",(d,w)->cancelIdleDialog(d))
            .setOnCancelListener(this::cancelIdleDialog).create());
    }
    private void pick(Local local,boolean host){
        if(!idle())return;
        if(host){begin(local,null);return;}
        EditText code=new EditText(activity);code.setSingleLine(true);
        code.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS|
            InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD);
        code.setHint("gbalink1:…");
        android.widget.LinearLayout box=new android.widget.LinearLayout(activity);
        box.setPadding(24,0,24,0);box.addView(code,new android.widget.LinearLayout.LayoutParams(-1,-2));
        showIdle(new AlertDialog.Builder(activity).setTitle("Pega la invitación")
            .setView(box).setNegativeButton("Volver",(d,w)->cancelIdleDialog(d))
            .setOnCancelListener(this::cancelIdleDialog)
            .setPositiveButton("Unirme",(d,w)->fromIdleDialog(d,local,()->{
                try{begin(local,DirectLanTls.parse(code.getText().toString()));}
                catch(Exception ex){toast("Invitación local inválida");}
            })).create());
    }
    // A queued status click must not carry over to a replacement dialog or cable.
    private boolean currentStatus(DialogInterface prompting,Attempt shownAttempt,DirectLanWire shownWire){
        return dialog==prompting&&attempt==shownAttempt&&channel==shownWire&&foreground();
    }
    private void cancelPreparing(DialogInterface prompting,Attempt expected){
        // Android can dispatch a retired dialog's listener after replacement.
        DirectLanInvitationActions.runCurrentDialog(dialog,prompting,()->current(expected),this::stop);
    }
    private void begin(Local local,DirectLanTls.Invite invite){
        if(!idle())return;
        if(invite!=null&&!local.reaches(invite.addr)){toast("La invitación apunta a otra red local");return;}
        if(!networkStillSelected(local)){networkChanged();return;}
        Attempt p=new Attempt(work);attempt=p;
        show(new AlertDialog.Builder(activity).setTitle("Preparando Link local")
            .setMessage("Mantén esta aplicación abierta.")
            .setNegativeButton("Cancelar",(d,w)->cancelPreparing(d,p))
            .setOnCancelListener(d->cancelPreparing(d,p)).create());
        try{
            p.work.submit(()->{
                int role=invite==null?0:1;
                try{
                    if(p.cancelled)return;
                    DirectLanTls.AuthorizedStream stream=role==0?hostSocket(local,p):DirectLanTls.joinChannel(invite,local.net.getSocketFactory(),p.guest);
                    DirectLanWire ready=new DirectLanWire(stream);p.wire=ready;
                    if(p.cancelled){ready.close();return;}
                    activity.runOnUiThread(()->DirectLanAdmissionReceipt.handoff(ready,
                        ()->currentOnNetwork(p,local),this::dismiss,()->retireClosed(p),receipt->{
                            // This ticket still owns the attempt; only now release its socket.
                            p.guest.release();attempt=null;channel=ready;admission=receipt;
                            peer.paired(role,ready,failure->admissionResult(receipt,failure));
                        }));
                }catch(Exception ex){activity.runOnUiThread(()->{
                    p.guest.stop();
                    if(current(p)){stop();toast(DirectLanInvitationActions.failureMessage(ex,role==0));}
                });}
            });
        }catch(RejectedExecutionException ex){stop();toast("Espera unos segundos y vuelve a intentar");}
    }
    private void retireClosed(Attempt expected){
        if(!current(expected))return;
        attempt=null;expected.stop();dismiss();
        toast("El otro dispositivo cerró Link por Wi-Fi antes de conectar.");
    }
    private void admissionResult(DirectLanAdmissionReceipt expected,String failure){
        if(admission!=expected||channel!=expected.wire||!permitted.getAsBoolean()
                ||activity.isDestroyed()||activity.isFinishing()||!expected.complete(failure==null))return;
        if(expected.ready()){
            if(dialog!=null&&dialog.isShowing())dialog.setMessage("Canal cifrado listo. Entra al modo Link de ambos juegos.");
            toast("Canal listo. Entra a Link en ambos juegos.");
        }else{
            channel=null;admission=null;expected.wire.close();dismiss();
            toast(failure!=null?failure:"Se perdió la conexión de Link. Intenta nuevamente.");
        }
    }
    private void cancelHostInvitation(DialogInterface prompting,Attempt expected){
        DirectLanInvitationActions.run(dialog==prompting,current(expected),this::stop);
    }
    private void copyHostInvitation(String code){
        ClipboardManager cb=(ClipboardManager)activity.getSystemService(Context.CLIPBOARD_SERVICE);
        if(cb==null)return;
        ClipData data=ClipData.newPlainText("Invitación Link local",code);
        android.os.PersistableBundle privateClip=new android.os.PersistableBundle();
        privateClip.putBoolean("android.content.extra.IS_SENSITIVE",true);
        data.getDescription().setExtras(privateClip);
        cb.setPrimaryClip(data);
        toast("Invitación copiada");
    }
    private DirectLanTls.AuthorizedStream hostSocket(Local local,Attempt p) throws Exception {
        try(DirectLanKeys keys=DirectLanKeys.create();
            DirectLanTls.Host host=DirectLanTls.host(local.address,keys.managers,keys.certificate)){
            p.host=host;
            if(p.cancelled)throw new IllegalStateException();
            activity.runOnUiThread(()->{
                if(currentOnNetwork(p,local)){
                    String code=host.invite.encode();
                    AlertDialog invitation=new AlertDialog.Builder(activity).setTitle("Tu invitación de un solo uso")
                        .setMessage(code).setNegativeButton("Cancelar",(d,w)->cancelHostInvitation(d,p))
                        .setPositiveButton("Copiar",null).setOnCancelListener(d->cancelHostInvitation(d,p)).create();
                    show(invitation);
                    invitation.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v->{
                        android.view.Window window=invitation.getWindow();
                        DirectLanInvitationActions.run(dialog==invitation,
                            invitation.isShowing()&&window!=null&&window.getDecorView().hasWindowFocus()&&currentOnNetwork(p,local),
                            ()->copyHostInvitation(code));
                    });
                }
            });
            return host.acceptChannelWhileConnected(local::reaches,waitingGuest->{
                if(!p.approval.beginWindow(20,TimeUnit.SECONDS))return false;
                activity.runOnUiThread(()->{
                    if(!p.approval.pending()||!currentOnNetwork(p,local)){p.approval.cancel();return;}
                    show(new AlertDialog.Builder(activity).setTitle("¿Aceptar al invitado?")
                        .setMessage("Tiene tu invitación de esta sesión. Acepta solo si esperabas a esta persona.")
                        .setNegativeButton("Rechazar",(d,w)->p.approval.respond(dialog==d,current(p),false))
                        .setPositiveButton("Aceptar",(d,w)->{
                            if(dialog==d&&currentOnNetwork(p,local))p.approval.respond(true,true,true);
                        })
                        .setOnCancelListener(d->p.approval.respond(dialog==d,current(p),false)).create());
                });
                try{return p.approval.awaitWhileConnected(20,TimeUnit.SECONDS,waitingGuest)&&!p.cancelled;}
                catch(InterruptedException ex){Thread.currentThread().interrupt();return false;}
            });
        }finally{p.host=null;}
    }
    void stop(){stop(false);}
    private void stop(boolean requested){
        if(presencePanel!=null){presencePanel.stop();presencePanel=null;}
        Attempt p=attempt;attempt=null;if(p!=null)p.stop();
        DirectLanWire w=channel;channel=null;admission=null;
        if(w!=null){
            if(requested){DirectLanInvitationActions.leaveCable(w,peer::leftByUser);}
            else{w.close();peer.stopped();}
        }
        dismiss();
    }
    void destroy(){stop();work.shutdownNow();}
}
