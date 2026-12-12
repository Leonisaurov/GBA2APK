package com.gitsnup.mgbaandroid;

import android.app.Activity;
import com.gba2apk.coop.CoopProfile.VerifiedCoopProfile;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.net.*;
import android.text.InputType;
import android.widget.EditText;
import android.widget.Toast;
import java.net.*;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.*;
import java.util.function.BooleanSupplier;

/** Foreground, explicitly confirmed manual LAN pairing. No discovery/broadcast yet. */
final class DirectCoopPanel {
    interface Peer {
        void paired(DirectCoopSession wire);
        void stopped();
        Runnable pendingWithdrawal();
    }
    private final Activity activity;
    private final Peer peer;
    private final BooleanSupplier permitted;
    private final Runnable disable;
    private final VerifiedCoopProfile profile;
    private final BooleanSupplier chatAvailable,chatEnabled;
    private final java.util.function.Consumer<Boolean> enableChat;
    private final ThreadPoolExecutor work=new ThreadPoolExecutor(1,1,0,TimeUnit.MILLISECONDS,
        new ArrayBlockingQueue<>(1),r->background("MakerLanPair",r));
    private Attempt attempt;
    private DirectCoopSession channel;
    private AlertDialog dialog;

    private static final class Local {
        final Network net;final InetAddress address; final int prefix;
        Local(Network n,InetAddress a,int p){net=n;address=a;prefix=p;}
        boolean reaches(InetAddress other){return DirectLanOptIn.sameSubnet(address,prefix,other);}
    }
    private static final class Attempt {
        final boolean chat;
        Attempt(boolean chat){this.chat=chat;}
        volatile boolean cancelled;
        volatile DirectCoopLanTls.Host host;
        volatile DirectCoopSession wire;
        final DirectCoopLanTls.AttemptSocket guest=new DirectCoopLanTls.AttemptSocket();
        final CountDownLatch approval=new CountDownLatch(1);
        volatile boolean allowed;
        void stop(){
            cancelled=true;approval.countDown();guest.stop();
            DirectCoopSession w=wire;
            if(w!=null)w.close();
            DirectCoopLanTls.Host h=host;
            if(h!=null)background("MakerLanCancel",()->{try{h.close();}catch(Exception ignored){}}).start();
        }
    }
    DirectCoopPanel(Activity a,Peer p,BooleanSupplier allow,Runnable revoke,VerifiedCoopProfile verified,
                    BooleanSupplier chatAvailable,BooleanSupplier chatEnabled,java.util.function.Consumer<Boolean> enableChat){
        activity=a;peer=p;permitted=allow;disable=revoke;profile=java.util.Objects.requireNonNull(verified);
        this.chatAvailable=chatAvailable;this.chatEnabled=chatEnabled;this.enableChat=enableChat;
    }
    private static Thread background(String name,Runnable r){
        Thread t=new Thread(r,name);t.setDaemon(true);return t;
    }
    private void dismiss(){
        if(dialog!=null){dialog.dismiss();dialog=null;}
    }
    private void show(AlertDialog d){dismiss();dialog=d;d.show();}
    private void toast(String text){Toast.makeText(activity,text,Toast.LENGTH_LONG).show();}
    private boolean current(Attempt p){return attempt==p&&!p.cancelled&&permitted.getAsBoolean()&&!activity.isDestroyed()&&!activity.isFinishing();}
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
    void showMenu(){
        if(!permitted.getAsBoolean())return;
        if(channel!=null&&channel.isClosed())stop();
        if(channel!=null||attempt!=null){
            Runnable withdraw=channel==null?null:peer.pendingWithdrawal();
            if(withdraw!=null){
                show(new AlertDialog.Builder(activity).setTitle("Invitación de partida pendiente")
                    .setItems(new String[]{"Retirar invitación","Desconectar Link","Desactivar Link"},(d,which)->{
                        if(which==0)withdraw.run();
                        else if(which==1)stop();
                        else if(which==2)disable.run();
                    }).setNegativeButton("Volver",null).create());
                return;
            }
            AlertDialog.Builder linked=new AlertDialog.Builder(activity).setTitle("Co‑op")
                .setMessage(channel==null?"Emparejamiento pendiente.":"Link conectado. En el juego, entra a Start > Coop. Los avatares solo aparecen si ambos aceptan.")
                .setNegativeButton("Volver",null).setPositiveButton("Desconectar",(d,w)->stop());
            if(chatAvailable.getAsBoolean()&&chatEnabled.getAsBoolean())
                linked.setNeutralButton("Desactivar chat",(d,w)->{enableChat.accept(false);stop();});
            else linked.setNeutralButton("Desactivar Link",(d,w)->disable.run());
            show(linked.create());
            return;
        }
        AlertDialog.Builder ready=new AlertDialog.Builder(activity).setTitle("Co‑op · Link por Wi‑Fi")
            .setMessage("Ambos necesitan la misma ROM parcheada. Conectar Link no comparte nada del juego. Dentro del juego, una persona invita y la otra acepta. Así comparten el nombre, el avatar y la posición. Tu aspecto se elige en Start > Aspecto. La partida no se comparte.")
            .setNegativeButton("Pegar invitación",(d,w)->selectNetwork(false))
            .setPositiveButton("Crear invitación",(d,w)->selectNetwork(true));
        if(chatAvailable.getAsBoolean()){
            ready.setNeutralButton(chatEnabled.getAsBoolean()?"Chat activado":"Chat desactivado",(d,w)->{
                if(!permitted.getAsBoolean())return;
                enableChat.accept(!chatEnabled.getAsBoolean());showMenu();
            });
        }
        show(ready.create());
    }
    private void selectNetwork(boolean host){
        if(!permitted.getAsBoolean())return;
        List<Local> local=networks();
        if(local.isEmpty()){toast("No encontré una red Wi‑Fi local IPv4");return;}
        if(local.size()==1){pick(local.get(0),host);return;}
        String[] choices=new String[local.size()];
        for(int i=0;i<choices.length;i++)choices[i]=local.get(i).address.getHostAddress();
        show(new AlertDialog.Builder(activity).setTitle("Elige la IP de tu red local")
            .setItems(choices,(d,i)->pick(local.get(i),host)).setNegativeButton("Volver",null).create());
    }
    private void pick(Local local,boolean host){
        if(!permitted.getAsBoolean())return;
        if(host){begin(local,null);return;}
        EditText code=new EditText(activity);code.setSingleLine(true);
        code.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS|
            InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD);
        code.setHint("gbalink3:…");
        android.widget.LinearLayout box=new android.widget.LinearLayout(activity);
        box.setPadding(24,0,24,0);box.addView(code,new android.widget.LinearLayout.LayoutParams(-1,-2));
        show(new AlertDialog.Builder(activity).setTitle("Pega la invitación")
            .setView(box).setNegativeButton("Volver",null)
            .setPositiveButton("Unirme",(d,w)->{
                try{begin(local,DirectCoopLanTls.parse(code.getText().toString()));}
                catch(Exception ex){toast("Se requiere una invitación co‑op compatible");}
            }).create());
    }
    private void begin(Local local,DirectCoopLanTls.Invite invite){
        if(!permitted.getAsBoolean())return;
        if(invite!=null&&!local.reaches(invite.addr)){toast("La invitación apunta a otra red local");return;}
        if(attempt!=null||channel!=null)return;
        Attempt p=new Attempt(chatAvailable.getAsBoolean()&&chatEnabled.getAsBoolean());attempt=p;
        show(new AlertDialog.Builder(activity).setTitle("Preparando co‑op")
            .setMessage("Mantén esta aplicación abierta.").setNegativeButton("Cancelar",(d,w)->stop())
            .setOnCancelListener(d->stop()).create());
        try{
            work.execute(()->{
                int role=invite==null?0:1;
                try{
                    if(p.cancelled)return;
                    DirectCoopLanTls.Authenticated socket=role==0?hostSocket(local,p):DirectCoopLanTls.join(invite,local.net.getSocketFactory(),p.guest);
                    p.wire=DirectChatEndpoints.pair(socket,profile,p.chat);
                    if(p.cancelled){p.wire.close();return;}
                    activity.runOnUiThread(()->{
                        if(!current(p)){p.wire.close();return;}
                        p.guest.release();attempt=null;channel=p.wire;dismiss();
                        peer.paired(channel);
                    });
                }catch(Exception ex){activity.runOnUiThread(()->{
                    p.guest.stop();
                    if(current(p)){stop();toast("No se pudo enlazar. Revisa que ambos tengan la misma versión del parche y estén en la misma Wi‑Fi.");}
                });}
            });
        }catch(RejectedExecutionException ex){stop();toast("Espera unos segundos y vuelve a intentar");}
    }
    private DirectCoopLanTls.Authenticated hostSocket(Local local,Attempt p) throws Exception {
        try(DirectLanKeys keys=DirectLanKeys.create();
            DirectCoopLanTls.Host host=DirectCoopLanTls.host(local.address,keys.managers,keys.certificate)){
            p.host=host;
            if(p.cancelled)throw new IllegalStateException();
            activity.runOnUiThread(()->{
                if(current(p)){
                    String code=host.invite.encode();
                    AlertDialog invitation=new AlertDialog.Builder(activity).setTitle("Tu invitación de un solo uso")
                        .setMessage(code).setNegativeButton("Cancelar",(d,w)->cancelHostInvitation(p,d))
                        .setPositiveButton("Copiar",null).setOnCancelListener(d->cancelHostInvitation(p,d)).create();
                    show(invitation);
                    invitation.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v->{
                        ClipboardManager cb=(ClipboardManager)activity.getSystemService(Context.CLIPBOARD_SERVICE);
                        if(cb!=null){
                            ClipData data=ClipData.newPlainText("Invitación Link local",code);
                            android.os.PersistableBundle privateClip=new android.os.PersistableBundle();
                            privateClip.putBoolean("android.content.extra.IS_SENSITIVE",true);
                            data.getDescription().setExtras(privateClip);cb.setPrimaryClip(data);
                            toast("Invitación copiada");
                        }
                    });
                }
            });
            return host.accept(local::reaches,()->{
                activity.runOnUiThread(()->{
                    if(!current(p)){p.approval.countDown();return;}
                    show(new AlertDialog.Builder(activity).setTitle("¿Aceptar al invitado?")
                        .setMessage("Tiene tu invitación de Link. Si aceptas solo se establece la conexión. Para jugar, ambos deben confirmar la invitación dentro del juego.")
                        .setNegativeButton("Rechazar",(d,w)->p.approval.countDown())
                        .setPositiveButton("Aceptar",(d,w)->{p.allowed=true;p.approval.countDown();})
                        .setOnCancelListener(d->p.approval.countDown()).create());
                });
                try{return p.approval.await(20,TimeUnit.SECONDS)&&p.allowed&&!p.cancelled;}
                catch(InterruptedException ex){Thread.currentThread().interrupt();return false;}
            });
        }finally{p.host=null;}
    }
    private void cancelHostInvitation(Attempt expected,android.content.DialogInterface prompting){
        // OnCancel may be delivered after the prompt was hidden; identity, not visibility, owns it.
        DirectCoopInvitationCancel.run(dialog==prompting,current(expected),this::stop);
    }
    void stop(){
        Attempt p=attempt;attempt=null;if(p!=null)p.stop();
        DirectCoopSession w=channel;channel=null;if(w!=null){w.close();peer.stopped();}
        dismiss();
    }
    void destroy(){stop();work.shutdownNow();}
}
