package com.gitsnup.mgbaandroid;

import android.Manifest;
import android.app.*;
import android.bluetooth.*;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.SystemClock;
import android.view.WindowManager;
import android.widget.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.BooleanSupplier;

final class ClassicLinkPanel {
    static final int REQUEST=9631;
    private static final UUID SERVICE=UUID.fromString("c0a8598b-5840-456d-a651-e0dc74c11c52");
    interface Peer {void paired(int role,DirectLinkOwner.Channel channel,java.util.function.Consumer<String> result);}

    static boolean available(Activity activity){
        if(Build.VERSION.SDK_INT<31)return false;
        try{
            android.os.Bundle b=activity.getPackageManager().getApplicationInfo(
                activity.getPackageName(),PackageManager.GET_META_DATA).metaData;
            return b!=null && b.getBoolean("app.gbamaker.LINK_BLUETOOTH_EXPERIMENTAL",false)
                && activity.getPackageManager().hasSystemFeature(PackageManager.FEATURE_BLUETOOTH);
        }catch(PackageManager.NameNotFoundException e){return false;}
    }
    private final Activity activity;
    private final HandlerThreadlessUi ui;
    private final BooleanSupplier live;
    private final Peer peer;
    private final BooleanSupplier leaveByUser;
    private final ClassicInviteClipboard clipboard;
    private boolean copiedHost, deferredClipboardClear;
    private int clipboardRetryEpoch;
    private Attempt pending;
    private ClassicPermissionFence.BondLease<ClassicAsyncChannel> current;
    private AlertDialog dialog;
    private boolean retired;
    ClassicLinkPanel(Activity activity,BooleanSupplier live,Peer peer,BooleanSupplier leaveByUser){
        this.activity=activity;this.live=live;this.peer=peer;ui=new HandlerThreadlessUi(activity);
        this.leaveByUser=leaveByUser;
        clipboard=new ClassicInviteClipboard(activity);
    }
    private boolean usable(){return !retired && live.getAsBoolean() && !activity.isDestroyed();}
    private boolean allowed(){return activity.checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT)==PackageManager.PERMISSION_GRANTED;}
    boolean ownsCable(){return current!=null&&!current.channel.isClosed();}
    void show(){
        if(!usable())return;
        if(revalidateCurrentCable())return;
        if(current!=null){
            ClassicPermissionFence.BondLease<ClassicAsyncChannel> shown=current;
            showDialog(new AlertDialog.Builder(activity).setTitle("Link Bluetooth")
                .setMessage(shown.admission.ready()?
                    "Cable conectado. Abre el multijugador por cable dentro del juego.":"Emparejamiento Bluetooth pendiente.")
                .setNegativeButton("Volver",null).setPositiveButton("Desconectar",(d,w)->{
                    if(!ClassicPermissionFence.voluntaryDeparture(dialog!=null&&dialog==d&&dialog.isShowing(),current==shown,usable(),shown.channel::isClosed))
                        return;
                    current=null;
                    if(!leaveByUser.getAsBoolean())shown.channel.close();
                }).create());
            return;
        }
        if(pending!=null){if(keepFresh(pending))cancel();return;}
        if(!allowed()){
            showDialog(new AlertDialog.Builder(activity).setTitle("Link Bluetooth experimental")
                .setMessage("Solo se conectará con un dispositivo que ya emparejaste. Activa Bluetooth en Android. Para conectar, primero concede el permiso de dispositivos cercanos.")
                .setNegativeButton("Volver",null).setPositiveButton("Continuar",(d,w)->{
                    // Android may dispatch the retired prompt after Home/replacement.
                    if(dialog==d&&usable()&&!activity.isFinishing()&&!allowed())
                        activity.requestPermissions(new String[]{Manifest.permission.BLUETOOTH_CONNECT},REQUEST);
                }).create());
            return;
        }
        BluetoothManager manager=activity.getSystemService(BluetoothManager.class);
        BluetoothAdapter bt=manager==null?null:manager.getAdapter();
        try{
            if(bt==null || !bt.isEnabled()){message("Activa Bluetooth en Android y empareja ambos dispositivos.");return;}
        }catch(SecurityException changed){message("Permiso de Bluetooth no disponible.");return;}
        showDialog(new AlertDialog.Builder(activity).setTitle("Link Bluetooth experimental")
            .setItems(new String[]{"Anfitrión: crear invitación","Invitado: usar invitación"},(d,w)->{
                if(mayUseCurrentPrompt(d))choose(bt,w==0);
            })
            .setNegativeButton("Volver",null).create());
    }
    void result(){if(usable()){if(allowed())show();else message("Permiso de Bluetooth no concedido.");}}
    private void choose(BluetoothAdapter bt,boolean host){
        if(!usable()||!allowed())return;
        try{
            List<BluetoothDevice> devices=new ArrayList<>();
            for(BluetoothDevice device:bt.getBondedDevices())if(device.getBondState()==BluetoothDevice.BOND_BONDED)devices.add(device);
            if(devices.isEmpty()){message("Empareja ambos dispositivos desde los ajustes de Android.");return;}
            devices.sort(Comparator.comparing(BluetoothDevice::getAddress));
            String[] choices=new String[devices.size()];
            for(int i=0;i<choices.length;i++)choices[i]=label(devices.get(i));
            showDialog(new AlertDialog.Builder(activity).setTitle("Selecciona el dispositivo emparejado")
                .setItems(choices,(d,w)->{
                    if(!mayUseCurrentPrompt(d))return;
                    BluetoothDevice selected=devices.get(w);
                    if(host)start(selected,true,null);else askCode(selected);
                }).setNegativeButton("Volver",null).create());
        }catch(SecurityException revoked){message("Permiso de Bluetooth no disponible.");}
    }
    private static String label(BluetoothDevice d){
        String n=d.getName();
        n=n==null?"":n.replaceAll("[\\p{Cc}\\p{Cf}]","").trim();
        if(n.length()>42)n=n.substring(0,42);
        String addr=d.getAddress();
        return (n.isEmpty()?"Dispositivo":n)+" · "+addr.substring(Math.max(0,addr.length()-5));
    }
    private void askCode(BluetoothDevice device){
        EditText entry=new EditText(activity);
        entry.setSingleLine(true);
        entry.setInputType(android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        entry.setImeOptions(android.view.inputmethod.EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING);
        entry.setImportantForAutofill(android.view.View.IMPORTANT_FOR_AUTOFILL_NO);
        AlertDialog popup=new AlertDialog.Builder(activity).setTitle("Invitación Bluetooth")
            .setView(entry).setNegativeButton("Cancelar",null).setPositiveButton("Conectar",(d,w)->{
                if(!mayUseCurrentPrompt(d))return;
                String code=entry.getText().toString().trim();
                entry.setText("");
                try{byte[][] checked=ClassicPeerTls.decode(code);Arrays.fill(checked[1],(byte)0);}
                catch(IllegalArgumentException bad){message("Invitación Bluetooth inválida.");return;}
                start(device,false,code);
            }).create();
        popup.setButton(AlertDialog.BUTTON_NEUTRAL,"Pegar código",(d,w)->{});
        popup.setOnDismissListener(d->entry.setText(""));
        secureDialog(popup);
        popup.getButton(AlertDialog.BUTTON_NEUTRAL).setOnClickListener(v->{
            if(!mayUseInvitationClipboard(popup))return;
            String code=clipboard.paste();
            if(code==null){entry.setError("No hay una invitación Bluetooth válida en el portapapeles.");return;}
            entry.setText(code);entry.setSelection(entry.length());
        });
    }
    private void start(BluetoothDevice selected,boolean host,String code){
        if(revalidateCurrentCable())return;
        if(!usable()||!allowed()||pending!=null||current!=null)return;
        BluetoothManager manager=activity.getSystemService(BluetoothManager.class);
        BluetoothAdapter bt=manager==null?null:manager.getAdapter();
        if(bt==null)return;
        final Attempt a=new Attempt();
        pending=a;
        ui.timeout(()->keepFresh(a),ClassicInvitationDeadline.TTL_MS);
        ClassicAsyncChannel.thread("ClassicPlayerPair",()->{
            ClassicAsyncChannel channel=null;
            try {
                if(selected.getBondState()!=BluetoothDevice.BOND_BONDED)throw new IOException();
                if(host){
                    try(ClassicPeerTls.Host key=new ClassicPeerTls.Host();BluetoothServerSocket listener=a.add(
                        bt.listenUsingRfcommWithServiceRecord("GBA2APK Bluetooth Link",SERVICE))){
                        invite(a,key.invite());
                        BluetoothSocket transport=a.add(a.deadline.acceptSelected(SystemClock::elapsedRealtime,
                            ()->!a.closed.get()&&allowed()&&stillBonded(selected),listener::accept,
                            socket->selected.equals(socket.getRemoteDevice())));
                        verify(transport,selected);
                        channel=key.accept(transport.getInputStream(),transport.getOutputStream(),transport,
                            ()->approve(a,selected));
                    }
                } else {
                    BluetoothSocket transport=a.add(selected.createRfcommSocketToServiceRecord(SERVICE));
                    transport.connect();
                    verify(transport,selected);
                    channel=ClassicPeerTls.guest(code,transport.getInputStream(),transport.getOutputStream(),transport,
                        ()->a.deadline.mayPresent(SystemClock::elapsedRealtime,a.closed::get,
                            this::allowed,()->stillBonded(selected)));
                }
                final ClassicAsyncChannel accepted=channel;
                ui.post(()->ClassicPermissionFence.handoff(usable(),allowed(),keepFresh(a),a.closed.get(),
                    ()->selected.getBondState()==BluetoothDevice.BOND_BONDED,accepted::isClosed,()->{
                    pending=null;
                    clearInvitationCopy();
                    hideDialog();
                    // Cleanup above can involve Android IPC; RX may have closed in the meantime.
                    if(accepted.isClosed()){
                        accepted.close();
                        message("El otro dispositivo cerró Link Bluetooth antes de conectar.");
                        return;
                    }
                    if(!usable()||!allowed()||!stillBonded(selected)){
                        accepted.close();
                        if(usable())message("Ya no está disponible el emparejamiento de Link Bluetooth.");
                        return;
                    }
                    ClassicPermissionFence.BondLease<ClassicAsyncChannel> lease=
                        new ClassicPermissionFence.BondLease<>(accepted,accepted::isClosed,
                            ()->selected.getBondState()==BluetoothDevice.BOND_BONDED);
                    current=lease;
                    peer.paired(host?0:1,accepted,failure->admissionResult(lease,failure));
                },()->{
                    accepted.close();
                    if(pending==a){
                        cancel();
                        if(usable()&&allowed())message("No se pudo completar Link Bluetooth.");
                    }
                }));
            }catch(Exception rejected){
                if(channel!=null)channel.close();
                ui.post(()->{if(keepFresh(a)){cancel();if(usable())message("No se autorizó o no se pudo conectar por Bluetooth.");}});
            }
        }).start();
    }
    private boolean revalidateCurrentCable(){
        ClassicPermissionFence.BondLease<ClassicAsyncChannel> lease=current;
        if(lease==null)return false;
        lease.revalidate(()->current,usable(),this::allowed,(expected,loss)->{
            if(current!=expected)return;
            current=null;expected.channel.close();hideDialog();
            if(usable())message(loss==ClassicPermissionFence.CableLoss.DISCONNECTED?
                "Se perdió la conexión Bluetooth. Puedes volver a enlazar.":
                "Ya no está disponible el emparejamiento de Link Bluetooth.");
        });
        return current!=lease;
    }
    private void admissionResult(ClassicPermissionFence.BondLease<ClassicAsyncChannel> expected,String failure){
        if(current!=expected)return;
        boolean permitted=usable()&&ClassicPermissionFence.stillBonded(this::allowed);
        boolean bonded=permitted&&ClassicPermissionFence.stillBonded(expected.bonded);
        if(current!=expected||!expected.admission.complete(true,bonded,failure==null))return;
        if(expected.admission.ready()){
            if(dialog!=null&&dialog.isShowing())
                dialog.setMessage("Cable conectado. Abre el multijugador por cable dentro del juego.");
            Toast.makeText(activity,"Bluetooth autorizado. Abre Link dentro del juego.",Toast.LENGTH_SHORT).show();
        }else{
            current=null;expected.channel.close();hideDialog();
            if(permitted)message(!bonded?"Ya no está disponible el emparejamiento de Link Bluetooth.":
                failure!=null?failure:"Se perdió la conexión Bluetooth antes de iniciar Link.");
        }
    }
    private static void verify(BluetoothSocket socket,BluetoothDevice selected)throws IOException{
        if(!selected.equals(socket.getRemoteDevice())||selected.getBondState()!=BluetoothDevice.BOND_BONDED)
            throw new IOException("Different bonded peer");
    }
    private void invite(Attempt a,String code){
        ui.post(()->{
            if(!keepFresh(a)||!usable())return;
            TextView text=new TextView(activity);
            text.setText(code);
            text.setPadding(22,22,22,22);
            AlertDialog popup=new AlertDialog.Builder(activity).setTitle("Comparte la invitación fuera de Bluetooth")
                .setView(text).setNegativeButton("Cancelar",(d,w)->cancelInvitation(a,d))
                .setOnCancelListener(d->cancelInvitation(a,d)).create();
            popup.setButton(AlertDialog.BUTTON_POSITIVE,"Copiar código",(d,w)->{});
            popup.setOnDismissListener(d->text.setText(""));
            secureDialog(popup);
            popup.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v->{
                // The approval dialog may replace this prompt without changing Attempt.
                if(!mayUseInvitationClipboard(popup)||!keepFresh(a)||!clipboard.copy(code))return;
                ++clipboardRetryEpoch;deferredClipboardClear=false;copiedHost=true;
                Toast.makeText(activity,"Código copiado. Regresa al juego antes de que tu amigo se conecte.",Toast.LENGTH_LONG).show();
            });
        });
    }
    private void cancelInvitation(Attempt expected,android.content.DialogInterface prompting){
        // Android posts back/outside cancellation after dismissing the dialog.
        if(ClassicPermissionFence.invitationCancel(dialog==prompting,pending==expected,usable()))cancel();
    }
    private boolean mayUseCurrentPrompt(android.content.DialogInterface prompting){
        return ClassicPermissionFence.currentPromptAction(dialog==prompting,usable(),allowed());
    }
    private boolean mayUseInvitationClipboard(AlertDialog prompting){
        android.view.Window window=prompting.getWindow();
        return ClassicPermissionFence.invitationClipboard(dialog==prompting&&prompting.isShowing(),
            window!=null&&window.getDecorView().hasWindowFocus(),usable(),allowed());
    }
    private static boolean stillBonded(BluetoothDevice selected){
        return ClassicPermissionFence.stillBonded(()->selected.getBondState()==BluetoothDevice.BOND_BONDED);
    }
    private boolean canApprove(Attempt a,BluetoothDevice selected){
        return ClassicPermissionFence.canApprove(usable(),allowed(),keepFresh(a),a.closed.get(),
            ()->selected.getBondState()==BluetoothDevice.BOND_BONDED);
    }
    private boolean approve(Attempt a,BluetoothDevice selected){
        ClassicPermissionFence.HostApproval approval=new ClassicPermissionFence.HostApproval();
        if(!a.consent.begin(approval))return false;
        try{
            ui.post(()->{
                if(!canApprove(a,selected)){approval.dismiss();return;}
                final String name;
                try{name=label(selected);}
                catch(SecurityException changed){approval.dismiss();return;}
                clearInvitationCopy();
                AlertDialog popup=new AlertDialog.Builder(activity).setTitle("Autorizar Link Bluetooth")
                    .setMessage("¿Conectar con "+name+"?")
                    .setNegativeButton("Rechazar",(d,w)->approval.answer(dialog==d,false))
                    .setPositiveButton("Autorizar",(d,w)->{
                        if(dialog==d){
                            boolean permitted=canApprove(a,selected);
                            approval.answer(dialog==d,permitted);
                        }
                    }).create();
                popup.setOnDismissListener(d->approval.dismiss());showDialog(popup);
            });
            return approval.await(20,TimeUnit.SECONDS)&&!a.closed.get()&&a.fresh();
        }catch(InterruptedException e){Thread.currentThread().interrupt();return false;}
        finally{a.consent.end(approval);}
    }
    private void message(String detail){
        showDialog(new AlertDialog.Builder(activity).setTitle("Link Bluetooth")
            .setMessage(detail).setPositiveButton("Aceptar",null).create());
    }
    private void showDialog(AlertDialog next){hideDialog();dialog=next;next.show();}
    private void secureDialog(AlertDialog next){
        next.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        showDialog(next);
    }
    private void hideDialog(){if(dialog!=null){dialog.dismiss();dialog=null;}}
    private void clearInvitationCopy(){
        copiedHost=false;
        deferredClipboardClear=!clipboard.clearOwned();
        if(deferredClipboardClear)retryClipboardClear(++clipboardRetryEpoch,5);
    }
    private void retryClipboardClear(int epoch,int retries){
        if(epoch!=clipboardRetryEpoch||!deferredClipboardClear||!usable()||!activity.hasWindowFocus())return;
        deferredClipboardClear=!clipboard.clearOwned();
        if(deferredClipboardClear&&retries>0)ui.timeout(()->retryClipboardClear(epoch,retries-1),250);
    }
    boolean mayPauseForCopy(){
        return copiedHost && pending!=null && !ownsCable() && !retired;
    }
    void resume(){
        // A copied pre-approval attempt may survive a brief background
        // switch. Restore it only while Android still grants this access.
        if(pending!=null&&!keepFresh(pending))return;
        if(pending!=null&&ClassicPermissionFence.mustCancelOnResume(true,ClassicPermissionFence.stillBonded(this::allowed))){pause();return;}
        revalidateCurrentCable();
        if(deferredClipboardClear)retryClipboardClear(++clipboardRetryEpoch,5);
    }
    private boolean keepFresh(Attempt a){
        if(pending!=a)return false;
        if(a.fresh())return true;
        cancel();
        if(usable())message("La invitación caducó. Crea una nueva.");
        return false;
    }
    private void cancel(){
        Attempt a=pending;pending=null;
        if(a!=null)a.cancel();
        hideDialog();
        clearInvitationCopy();
    }
    void pause(){
        cancel();
        if(current!=null){current.channel.close();current=null;}
    }
    void destroy(){
        retired=true;pause();
        ui.clear();
    }
    private static final class Attempt {
        private final ClassicInvitationDeadline deadline=new ClassicInvitationDeadline(SystemClock.elapsedRealtime());
        boolean fresh(){return deadline.fresh(SystemClock.elapsedRealtime());}
        final AtomicBoolean closed=new AtomicBoolean();
        final ClassicPermissionFence.HostConsent consent=new ClassicPermissionFence.HostConsent();
        private final List<Closeable> handles=new ArrayList<>();
        synchronized <T extends Closeable> T add(T socket)throws IOException{
            if(closed.get()){socket.close();throw new IOException("Retired attempt");}
            handles.add(socket);return socket;
        }
        void cancel(){
            if(!closed.compareAndSet(false,true))return;
            consent.cancel(); // Do not wait for Android to dispatch a dialog dismissal.
            ClassicAsyncChannel.thread("ClassicPlayerCancel",()->{
                List<Closeable> sockets;
                synchronized(this){sockets=new ArrayList<>(handles);handles.clear();}
                for(Closeable socket:sockets)try{socket.close();}catch(IOException ignored){}
            }).start();
        }
    }
    private static final class HandlerThreadlessUi {
        private final android.os.Handler handler;
        HandlerThreadlessUi(Activity a){handler=new android.os.Handler(a.getMainLooper());}
        void post(Runnable r){handler.post(r);}
        void timeout(Runnable r,long ms){handler.postDelayed(r,ms);}
        void clear(){handler.removeCallbacksAndMessages(null);}
    }
}
