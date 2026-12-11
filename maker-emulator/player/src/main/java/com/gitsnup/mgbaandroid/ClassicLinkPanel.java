package com.gitsnup.mgbaandroid;

import android.Manifest;
import android.app.*;
import android.bluetooth.*;
import android.content.pm.PackageManager;
import android.os.Build;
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
    interface Peer {void paired(int role,DirectLinkOwner.Channel channel);}

    static boolean available(Activity activity){
        if(Build.VERSION.SDK_INT<31)return false;
        try{
            android.os.Bundle b=activity.getPackageManager().getApplicationInfo(
                activity.getPackageName(),PackageManager.GET_META_DATA).metaData;
            return b!=null && b.getBoolean("app.gbamaker.LAB_CLASSIC_LINK",false)
                && activity.getPackageManager().hasSystemFeature(PackageManager.FEATURE_BLUETOOTH);
        }catch(PackageManager.NameNotFoundException e){return false;}
    }
    private final Activity activity;
    private final HandlerThreadlessUi ui;
    private final BooleanSupplier live;
    private final Peer peer;
    private final ClassicInviteClipboard clipboard;
    private boolean copiedHost, deferredClipboardClear;
    private Attempt pending;
    private ClassicAsyncChannel current;
    private AlertDialog dialog;
    private boolean retired;
    private Boolean fixtureMode;
    private boolean fixture(){
        if(fixtureMode==null)fixtureMode=fixtureEligible(activity);
        return fixtureMode;
    }
    static boolean fixtureEligible(Activity activity){
        try{
            android.content.pm.ApplicationInfo info=activity.getPackageManager().getApplicationInfo(
                activity.getPackageName(),PackageManager.GET_META_DATA);
            if((info.flags&android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE)==0 || info.metaData==null ||
                !info.metaData.getBoolean("app.gbamaker.LAB_CLASSIC_FIXTURE",false))return false;
            java.security.MessageDigest md=java.security.MessageDigest.getInstance("SHA-256");
            try(InputStream in=activity.getAssets().open("game.gba")){
                byte[] b=new byte[1024];int n,total=0;
                while((n=in.read(b))!=-1){total+=n;if(total>2048)return false;md.update(b,0,n);}
            }
            StringBuilder sum=new StringBuilder();
            for(byte v:md.digest())sum.append(String.format(java.util.Locale.ROOT,"%02x",v&255));
            String hex=sum.toString();
            return hex.equals("9fda6f78ffa4cf66df645b1be965a6dc83e9b47cda3b79c9ba6d7c62c2471ac6")||
                hex.equals("aac40a2624be81284c252f0df1070fb19f4530a292a6d6a2466929f9938e60da");
        }catch(Exception unavailable){return false;}
    }
    private void fixtureMark(String phase){if(fixture())android.util.Log.i("MakerClassicPlayer",phase);}
    private String fixtureInvite() throws IOException {
        File f=new File(activity.getFilesDir(),"ci-invite-in");
        try(InputStream in=new FileInputStream(f)){
            if(!f.delete())throw new IOException();
            byte[] bytes=new byte[80];
            try{
                new DataInputStream(in).readFully(bytes);
                if(in.read()!=-1)throw new IOException();
                return new String(bytes,java.nio.charset.StandardCharsets.US_ASCII);
            }finally{Arrays.fill(bytes,(byte)0);}
        }
    }
    ClassicLinkPanel(Activity activity,BooleanSupplier live,Peer peer){
        this.activity=activity;this.live=live;this.peer=peer;ui=new HandlerThreadlessUi(activity);
        clipboard=new ClassicInviteClipboard(activity);
    }
    private boolean usable(){return !retired && live.getAsBoolean() && !activity.isDestroyed();}
    private boolean allowed(){return activity.checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT)==PackageManager.PERMISSION_GRANTED;}
    boolean ownsCable(){return current!=null&&!current.isClosed();}
    void show(){
        if(!usable())return;
        if(current!=null && !current.isClosed()){
            showDialog(new AlertDialog.Builder(activity).setTitle("Link Bluetooth")
                .setMessage("Cable conectado. Abre el multijugador por cable dentro del juego.")
                .setNegativeButton("Volver",null).setPositiveButton("Desconectar",(d,w)->{
                    if(current!=null){current.close();current=null;}
                }).create());
            return;
        }
        if(pending!=null){cancel();return;}
        if(!allowed()){
            showDialog(new AlertDialog.Builder(activity).setTitle("Link Bluetooth experimental")
                .setMessage("Solo se conectará con un dispositivo que ya emparejaste. Activa Bluetooth en Android. Para conectar, primero concede el permiso de dispositivos cercanos.")
                .setNegativeButton("Volver",null).setPositiveButton("Continuar",(d,w)->
                    activity.requestPermissions(new String[]{Manifest.permission.BLUETOOTH_CONNECT},REQUEST)).create());
            return;
        }
        BluetoothManager manager=activity.getSystemService(BluetoothManager.class);
        BluetoothAdapter bt=manager==null?null:manager.getAdapter();
        try{
            if(bt==null || !bt.isEnabled()){message("Activa Bluetooth en Android y empareja ambos dispositivos.");return;}
        }catch(SecurityException changed){message("Permiso de Bluetooth no disponible.");return;}
        showDialog(new AlertDialog.Builder(activity).setTitle("Link Bluetooth experimental")
            .setItems(new String[]{"Anfitrión: crear invitación","Invitado: usar invitación"},(d,w)->choose(bt,w==0))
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
                .setItems(choices,(d,w)->{BluetoothDevice selected=devices.get(w);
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
        entry.setEnabled(!fixture());
        entry.setInputType(android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        entry.setImeOptions(android.view.inputmethod.EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING);
        entry.setImportantForAutofill(android.view.View.IMPORTANT_FOR_AUTOFILL_NO);
        AlertDialog popup=new AlertDialog.Builder(activity).setTitle("Invitación Bluetooth")
            .setView(entry).setNegativeButton("Cancelar",null).setPositiveButton("Conectar",(d,w)->{
                final String code;
                try{code=fixture()?fixtureInvite():entry.getText().toString().trim();}
                catch(IOException missing){message("Invitación de prueba no disponible.");return;}
                entry.setText("");
                try{byte[][] checked=ClassicPeerTls.decode(code);Arrays.fill(checked[1],(byte)0);}
                catch(IllegalArgumentException bad){message("Invitación Bluetooth inválida.");return;}
                start(device,false,code);
            }).create();
        if(!fixture())popup.setButton(AlertDialog.BUTTON_NEUTRAL,"Pegar código",(d,w)->{});
        popup.setOnDismissListener(d->entry.setText(""));
        secureDialog(popup);
        if(!fixture())popup.getButton(AlertDialog.BUTTON_NEUTRAL).setOnClickListener(v->{
            String code=clipboard.paste();
            if(code==null){entry.setError("No hay una invitación Bluetooth válida en el portapapeles.");return;}
            entry.setText(code);entry.setSelection(entry.length());
        });
    }
    private void start(BluetoothDevice selected,boolean host,String code){
        if(!usable()||!allowed()||pending!=null||current!=null&&!current.isClosed())return;
        BluetoothManager manager=activity.getSystemService(BluetoothManager.class);
        BluetoothAdapter bt=manager==null?null:manager.getAdapter();
        if(bt==null)return;
        final Attempt a=new Attempt();
        pending=a;
        ui.timeout(()->{if(pending==a){cancel();if(usable())message("La invitación caducó.");}},90000);
        ClassicAsyncChannel.thread("ClassicPlayerPair",()->{
            ClassicAsyncChannel channel=null;
            try {
                if(selected.getBondState()!=BluetoothDevice.BOND_BONDED)throw new IOException();
                if(host){
                    try(ClassicPeerTls.Host key=new ClassicPeerTls.Host();BluetoothServerSocket listener=a.add(
                        bt.listenUsingRfcommWithServiceRecord("GBA2APK Bluetooth Link",SERVICE))){
                        invite(a,key.invite());
                        BluetoothSocket transport=a.add(listener.accept(85000));
                        verify(transport,selected);
                        channel=key.accept(transport.getInputStream(),transport.getOutputStream(),transport,
                            ()->approve(a,selected));
                    }
                } else {
                    BluetoothSocket transport=a.add(selected.createRfcommSocketToServiceRecord(SERVICE));
                    transport.connect();
                    verify(transport,selected);
                    channel=ClassicPeerTls.guest(code,transport.getInputStream(),transport.getOutputStream(),transport);
                }
                final ClassicAsyncChannel accepted=channel;
                ui.post(()->{
                    if(pending!=a||!usable()||a.closed.get()){accepted.close();return;}
                    pending=null;
                    clearInvitationCopy();
                    hideDialog();
                    current=accepted;
                    Toast.makeText(activity,"Bluetooth autorizado. Abre Link dentro del juego.",Toast.LENGTH_SHORT).show();
                    peer.paired(host?0:1,accepted);
                    fixtureMark("PLAYER_CLASSIC_CHANNEL_ACCEPTED");
                });
            }catch(Exception rejected){
                if(channel!=null)channel.close();
                ui.post(()->{if(pending==a){fixtureMark("PLAYER_CLASSIC_ATTEMPT_ENDED");cancel();if(usable())message("No se autorizó o no se pudo conectar por Bluetooth.");}});
            }
        }).start();
    }
    private static void verify(BluetoothSocket socket,BluetoothDevice selected)throws IOException{
        if(!selected.equals(socket.getRemoteDevice())||selected.getBondState()!=BluetoothDevice.BOND_BONDED)
            throw new IOException("Different bonded peer");
    }
    private void invite(Attempt a,String code){
        ui.post(()->{
            if(pending!=a||!usable())return;
            TextView text=new TextView(activity);
            if(fixture()){
                try(OutputStream out=activity.openFileOutput("ci-invite-out",Activity.MODE_PRIVATE)){
                    out.write(code.getBytes(java.nio.charset.StandardCharsets.US_ASCII));
                }catch(IOException fault){cancel();message("No se preparó la invitación de prueba.");return;}
                text.setText("Invitación de laboratorio preparada.");
                fixtureMark("PLAYER_CLASSIC_INVITE_READY");
            }else{text.setText(code);}
            text.setPadding(22,22,22,22);
            AlertDialog popup=new AlertDialog.Builder(activity).setTitle("Comparte la invitación fuera de Bluetooth")
                .setView(text).setNegativeButton("Cancelar",(d,w)->cancel())
                .setOnCancelListener(d->cancel()).create();
            if(!fixture())popup.setButton(AlertDialog.BUTTON_POSITIVE,"Copiar código",(d,w)->{});
            popup.setOnDismissListener(d->text.setText(""));
            secureDialog(popup);
            if(!fixture())popup.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v->{
                if(pending!=a||!usable()||!clipboard.copy(code))return;
                copiedHost=true;
                Toast.makeText(activity,"Código copiado. Regresa al juego antes de que tu amigo se conecte.",Toast.LENGTH_LONG).show();
            });
        });
    }
    private boolean approve(Attempt a,BluetoothDevice selected){
        CountDownLatch completed=new CountDownLatch(1);
        AtomicBoolean yes=new AtomicBoolean();
        ui.post(()->{
            if(pending!=a||!usable()){completed.countDown();return;}
            final String name;
            try{name=label(selected);}
            catch(SecurityException changed){completed.countDown();return;}
            clearInvitationCopy();
            AlertDialog popup=new AlertDialog.Builder(activity).setTitle("Autorizar Link Bluetooth")
                .setMessage("¿Conectar con "+name+"?")
                .setNegativeButton("Rechazar",(d,w)->fixtureMark("PLAYER_CLASSIC_DENIED_TAP"))
                .setPositiveButton("Autorizar",(d,w)->{yes.set(true);fixtureMark("PLAYER_CLASSIC_APPROVED_TAP");}).create();
            popup.setOnDismissListener(d->completed.countDown());showDialog(popup);
        });
        try{return completed.await(20,TimeUnit.SECONDS)&&yes.get()&&!a.closed.get();}
        catch(InterruptedException e){Thread.currentThread().interrupt();return false;}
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
        clipboard.clearOwned();
        deferredClipboardClear=!usable();
    }
    boolean mayPauseForCopy(){
        return copiedHost && pending!=null && !ownsCable() && !retired;
    }
    void resume(){
        if(deferredClipboardClear && activity.hasWindowFocus()){clipboard.clearOwned();deferredClipboardClear=false;}
    }
    private void cancel(){
        Attempt a=pending;pending=null;hideDialog();
        clearInvitationCopy();
        if(fixture())for(String name:new String[]{"ci-invite-out","ci-invite-in"})
            new File(activity.getFilesDir(),name).delete();
        if(a!=null)a.cancel();
    }
    void pause(){
        cancel();
        if(current!=null){current.close();current=null;}
    }
    void destroy(){
        retired=true;pause();
        ui.clear();
    }
    private static final class Attempt {
        final AtomicBoolean closed=new AtomicBoolean();
        private final List<Closeable> handles=new ArrayList<>();
        synchronized <T extends Closeable> T add(T socket)throws IOException{
            if(closed.get()){socket.close();throw new IOException("Retired attempt");}
            handles.add(socket);return socket;
        }
        void cancel(){
            if(!closed.compareAndSet(false,true))return;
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
