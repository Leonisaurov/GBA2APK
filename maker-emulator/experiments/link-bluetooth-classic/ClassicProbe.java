package app.gbamaker.bluetoothlab;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.bluetooth.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.os.*;
import android.text.InputType;
import com.gitsnup.mgbaandroid.ClassicAndroidTls;
import android.graphics.Insets;
import android.graphics.Rect;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.util.Log;
import android.widget.*;
import java.io.*;
import java.security.SecureRandom;
import java.util.*;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

public final class ClassicProbe extends Activity {
    private static final String TAG="MakerClassicLab", HOST="MakerClassicLab-Host", GUEST="MakerClassicLab-Guest";
    private static final UUID SERVICE=UUID.fromString("a144cfa4-c535-4fc1-b144-3ea0e14e1067");
    private static final UUID TLS_SERVICE=UUID.fromString("c0a8598b-5840-456d-a651-e0dc74c11c52");
    private static final String[] PERMISSIONS={Manifest.permission.BLUETOOTH_CONNECT,
        Manifest.permission.BLUETOOTH_SCAN,Manifest.permission.BLUETOOTH_ADVERTISE};
    private static final int ENABLE=1,VISIBLE=2,GRANT=3;
    private static final String ENABLE_TITLE="2. Encender Bluetooth";
    private static final String NEARBY_TITLE="1. Permisos de dispositivos cercanos";
    private final Handler main=new Handler(Looper.getMainLooper());
    private final Map<String,BluetoothDevice> matches=new HashMap<>();
    private BluetoothAdapter adapter;
    private LinearLayout form;
    private TextView status;
    private Button nearby;
    private boolean inquiry, registered, requestingNearby, nearbyArmed;
    private long scanEpoch;
    private Attempt active;
    private AlertDialog tlsDialog;
    private boolean ciHandoff(){
        return (getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE)!=0;
    }
    private boolean nativeFixture(){
        if(!ciHandoff())return false;
        try(InputStream in=getAssets().open("classic-native-marker")){
            return in.read()==1 && in.read()==-1;
        }catch(IOException absent){return false;}
    }
    private void useCiInvite(){
        File path=new File(getFilesDir(),"ci-invite-in");
        try(InputStream in=new FileInputStream(path)){
            if(!path.delete())throw new IOException();
            byte[] bytes=new byte[81]; int n=0;
            while(n<bytes.length){
                int k=in.read(bytes,n,bytes.length-n);
                if(k<0)break;
                n+=k;
            }
            if(n!=80 || in.read()!=-1)throw new IOException();
            String value=new String(bytes,0,n,java.nio.charset.StandardCharsets.US_ASCII);
            Arrays.fill(bytes,(byte)0);
            start(false,true,value);
        }catch(IOException rejected){mark("RFCOMM_TLS_HANDOFF_FAILED");}
    }

    @Override public void onCreate(Bundle saved){
        super.onCreate(saved);
        // API 35 is edge-to-edge. Keep actual pointer hit boxes out of the
        // status/nav bars; a visible UIAutomator node alone doesn't ensure this.
        getWindow().setDecorFitsSystemWindows(false);
        ScrollView scroll=new ScrollView(this);
        scroll.setContentDescription("maker_classic_probe_scroll");
        scroll.setClipToPadding(true);
        scroll.setOnApplyWindowInsetsListener((view, window)->{
            Insets safe=window.getInsetsIgnoringVisibility(
                WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            int margin=Math.round(12*getResources().getDisplayMetrics().density);
            view.setPadding(safe.left+margin,safe.top+margin,safe.right+margin,safe.bottom+margin);
            return WindowInsets.CONSUMED;
        });
        form=new LinearLayout(this);form.setOrientation(LinearLayout.VERTICAL);
        scroll.addView(form);setContentView(scroll);scroll.requestApplyInsets();
        status=new TextView(this);form.addView(status);
        BluetoothManager manager=getSystemService(BluetoothManager.class);
        adapter=manager==null?null:manager.getAdapter();
        if(adapter==null||!getPackageManager().hasSystemFeature(PackageManager.FEATURE_BLUETOOTH)){
            mark("NO_CLASSIC_ADAPTER");return;
        }
        mark("CLASSIC_ADAPTER_PRESENT");
        // Keep the successfully exercised enable row as one stable hit box.
        // First touch demonstrates denial; another explicit touch requests
        // access. Never call the framework request on the first touch.
        Button heading=button("Prueba de permisos y Bluetooth",()->{});
        heading.setEnabled(false);
        heading.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        nearby=button(ENABLE_TITLE,this::advanceAdapter);
        nearby.setContentDescription("maker_classic_nearby_request");
        nearby.setOnTouchListener((view,event)->{
            if(!nearbyArmed)return false;
            switch(event.getActionMasked()){
                case MotionEvent.ACTION_DOWN: Log.i(TAG,"NEARBY_POINTER_DOWN");break;
                case MotionEvent.ACTION_UP: Log.i(TAG,"NEARBY_POINTER_UP");break;
                case MotionEvent.ACTION_CANCEL: Log.i(TAG,"NEARBY_POINTER_CANCEL");break;
                default: break;
            }
            return false;
        });
        button("Anfitrión: visible en la radio",()->{
            if(!adapter.setName(HOST)){mark("HOST_NAME_FAILED");return;}
            Intent i=new Intent(BluetoothAdapter.ACTION_REQUEST_DISCOVERABLE);
            i.putExtra(BluetoothAdapter.EXTRA_DISCOVERABLE_DURATION,120);
            startActivityForResult(i,VISIBLE);
        });
        button("Anfitrión: verificar vínculo",()->readBond(GUEST));
        button("Invitado: verificar vínculo",()->readBond(HOST));
        button("Invitado: nombre de prueba",()->mark(adapter.setName(GUEST)?"GUEST_NAME_SET":"GUEST_NAME_FAILED"));
        button("Invitado: buscar anfitrión",this::scan);
        button("Invitado: emparejar anfitrión",this::bond);
        button("Anfitrión: abrir servidor RFCOMM",()->start(true));
        button("Invitado: probar conexión RFCOMM",()->start(false));
        button("Anfitrión: prueba TLS por Bluetooth",()->start(true,true,null));
        button("Invitado: ingresar invitación TLS",ciHandoff()?this::useCiInvite:this::askInvite);
        button("Cerrar sesión de prueba",()->{stop();mark("STOPPED");});
        IntentFilter f=new IntentFilter(BluetoothDevice.ACTION_FOUND);
        f.addAction(BluetoothAdapter.ACTION_DISCOVERY_FINISHED);
        f.addAction(BluetoothDevice.ACTION_BOND_STATE_CHANGED);
        registerReceiver(events,f,Context.RECEIVER_EXPORTED);
        registered=true;
    }

    @Override public boolean dispatchTouchEvent(MotionEvent event){
        if(event.getActionMasked()==MotionEvent.ACTION_DOWN && nearby!=null && nearbyArmed && !permitted()){
            Rect bounds=new Rect();
            if(nearby.isShown() && nearby.getGlobalVisibleRect(bounds)){
                int[] position=new int[2];
                nearby.getRootView().getLocationOnScreen(position);
                bounds.offset(position[0],position[1]);
                boolean inside=bounds.contains((int)event.getRawX(),(int)event.getRawY());
                Log.i(TAG,inside?"NEARBY_ACTIVITY_DOWN_INSIDE":"NEARBY_ACTIVITY_DOWN_OTHER");
            }else Log.i(TAG,"NEARBY_ACTIVITY_TARGET_HIDDEN");
        }
        return super.dispatchTouchEvent(event);
    }

    private void mark(String text){status.setText(text);Log.i(TAG,text);}
    private boolean permitted(){
        for(String p:PERMISSIONS)if(checkSelfPermission(p)!=PackageManager.PERMISSION_GRANTED)return false;
        return true;
    }
    private Button button(String title,Runnable task){
        Button b=new Button(this);b.setAllCaps(false);b.setText(title);form.addView(b);
        b.setOnClickListener(v->{
            if(v!=nearby&&!permitted()){mark("PERMISSIONS_REQUIRED");return;}
            try{task.run();}catch(SecurityException denied){mark("PERMISSION_REJECTED");}
        });
        return b;
    }
    private void advanceAdapter(){
        if(!permitted()){
            if(nearbyArmed){requestNearby();return;}
            nearbyArmed=true;
            nearby.setText(NEARBY_TITLE);
            mark("PERMISSIONS_REQUIRED");
            return;
        }
        if(adapter.isEnabled())mark("ADAPTER_ON");
        else startActivityForResult(new Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE),ENABLE);
    }
    private void requestNearby(){
        Log.i(TAG,"NEARBY_CLICK_RECEIVED");
        if(requestingNearby){Log.i(TAG,"NEARBY_DUPLICATE_BLOCKED");return;}
        if(permitted()){Log.i(TAG,"NEARBY_ALREADY_GRANTED");return;}
        Log.i(TAG,hasWindowFocus()?"NEARBY_CLICK_FOCUSED":"NEARBY_CLICK_UNFOCUSED");
        requestingNearby=true;
        try{
            requestPermissions(PERMISSIONS,GRANT);
            Log.i(TAG,"NEARBY_DISPATCH_RETURNED");
        }catch(SecurityException | IllegalArgumentException e){
            requestingNearby=false;
            Log.i(TAG,"NEARBY_DISPATCH_REJECTED");
            mark("PERMISSION_REJECTED");
        }
    }
    @Override public void onWindowFocusChanged(boolean focused){
        super.onWindowFocusChanged(focused);
        if(requestingNearby)Log.i(TAG,focused?"NEARBY_FOCUS_RETURNED":"NEARBY_FOCUS_LEFT");
    }
    @Override public void onRequestPermissionsResult(int n,String[] p,int[] results){
        super.onRequestPermissionsResult(n,p,results);
        if(n!=GRANT)return;
        requestingNearby=false;
        if(p.length==0 || results.length==0)Log.i(TAG,"NEARBY_RESULT_EMPTY");
        else if(p.length!=PERMISSIONS.length || p.length!=results.length)
            Log.i(TAG,"NEARBY_RESULT_PARTIAL");
        else Log.i(TAG,"NEARBY_RESULT_COMPLETE");
        boolean granted=permitted();
        if(granted){nearbyArmed=false;nearby.setText(ENABLE_TITLE);}
        mark(granted?"PERMISSIONS_GRANTED":"PERMISSIONS_DENIED");
    }
    @Override public void onActivityResult(int n,int result,Intent data){
        super.onActivityResult(n,result,data);
        if(n==ENABLE)mark(result==RESULT_OK?"ADAPTER_ON":"ENABLE_NOT_APPROVED");
        if(n==VISIBLE)mark(result>0?"DISCOVERABLE_APPROVED":"DISCOVERABLE_NOT_APPROVED");
    }
    private final BroadcastReceiver events=new BroadcastReceiver(){
        @Override public void onReceive(Context context,Intent i){
            if(!permitted())return;
            try{
                String action=i.getAction();
                BluetoothDevice d=i.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE);
                if(inquiry&&BluetoothDevice.ACTION_FOUND.equals(action)&&d!=null
                    &&(HOST.equals(i.getStringExtra(BluetoothDevice.EXTRA_NAME))||HOST.equals(d.getName()))){
                    matches.put(d.getAddress(),d);
                }else if(inquiry&&BluetoothAdapter.ACTION_DISCOVERY_FINISHED.equals(action)){
                    inquiry=false;
                    mark(matches.isEmpty()?"DISCOVERY_NO_PEER":matches.size()==1?"DISCOVERY_ONE_PEER":"DISCOVERY_AMBIGUOUS");
                }else if(BluetoothDevice.ACTION_BOND_STATE_CHANGED.equals(action)&&d!=null
                    &&peer()!=null&&peer().equals(d)){
                    int bond=d.getBondState();
                    if(bond==BluetoothDevice.BOND_BONDED)mark("BOND_CONFIRMED");
                    if(bond==BluetoothDevice.BOND_NONE)mark("BOND_NOT_ESTABLISHED");
                }
            }catch(SecurityException denied){mark("PERMISSION_REJECTED");}
        }
    };
    private BluetoothDevice peer(){return matches.size()==1?matches.values().iterator().next():null;}
    private void scan(){
        if(active!=null||inquiry){mark("BUSY");return;}
        if(!adapter.isEnabled()){mark("ADAPTER_NOT_ON");return;}
        long epoch=++scanEpoch;
        matches.clear();inquiry=adapter.startDiscovery();
        if(!inquiry){mark("DISCOVERY_START_FAILED");return;}
        mark("DISCOVERY_STARTED");
        main.postDelayed(()->{
            if(!inquiry||epoch!=scanEpoch)return;
            inquiry=false;
            if(permitted())try{adapter.cancelDiscovery();}catch(SecurityException ignored){}
            matches.clear();mark("DISCOVERY_TIMEOUT");
        },25000);
    }
    private void readBond(String expected){
        if(!adapter.isEnabled()){mark("BOND_READ_ADAPTER_OFF");return;}
        Set<BluetoothDevice> bonds=adapter.getBondedDevices();
        if(bonds.isEmpty()){mark("BOND_READ_EMPTY");return;}
        if(bonds.size()==1){
            BluetoothDevice d=bonds.iterator().next();
            if(expected.equals(d.getName()) && d.getBondState()==BluetoothDevice.BOND_BONDED){
                mark(expected.equals(HOST)?"BOND_READ_HOST":"BOND_READ_GUEST");
                return;
            }
        }
        mark("BOND_READ_UNEXPECTED");
    }
    private void bond(){
        BluetoothDevice p=peer();
        if(inquiry||p==null){mark("SCAN_FOR_ONE_PEER_FIRST");return;}
        if(p.getBondState()==BluetoothDevice.BOND_BONDED){mark("BOND_CONFIRMED");return;}
        mark(p.createBond()?"BOND_REQUESTED":"BOND_START_FAILED");
    }

    private static final class Attempt {
        volatile boolean stopped;
        Closeable object;
        synchronized <T extends Closeable> T own(T next)throws IOException{
            if(stopped){next.close();throw new IOException("Closed");}
            object=next;return next;
        }
        synchronized void close(){
            stopped=true;
            if(object!=null)try{object.close();}catch(IOException ignored){}
            object=null;
        }
    }
    private BluetoothDevice expectedBond(String name){
        Set<BluetoothDevice> bonds=adapter.getBondedDevices();
        if(bonds.size()!=1)return null;
        BluetoothDevice d=bonds.iterator().next();
        return name.equals(d.getName()) && d.getBondState()==BluetoothDevice.BOND_BONDED?d:null;
    }
    private void askInvite(){
        if(active!=null || inquiry){mark("BUSY");return;}
        EditText entry=new EditText(this);
        entry.setSingleLine(true);
        entry.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        AlertDialog prompt=new AlertDialog.Builder(this).setTitle("Invitación TLS fuera de banda")
            .setView(entry).setNegativeButton("Cancelar",null)
            .setPositiveButton("Conectar",(d,w)->{
                String invite=entry.getText().toString();entry.setText("");
                start(false,true,invite);
            }).create();
        prompt.setOnDismissListener(d->entry.setText(""));
        prompt.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        prompt.show();
    }
    private void displayInvite(Attempt a,String invite){
        main.post(()->{
            if(active!=a)return;
            TextView text=new TextView(this);text.setText(invite);
            tlsDialog=new AlertDialog.Builder(this).setTitle("Entrega este código fuera de banda")
                .setView(text).setPositiveButton("Cerrar",null).create();
            tlsDialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
            tlsDialog.show();
        });
    }
    private boolean approveTls(Attempt a){
        CountDownLatch done=new CountDownLatch(1);
        AtomicBoolean approved=new AtomicBoolean();
        main.post(()->{
            if(active!=a){done.countDown();return;}
            if(tlsDialog!=null)tlsDialog.dismiss();
            tlsDialog=new AlertDialog.Builder(this).setTitle("Autorizar sesión TLS del invitado emparejado")
                .setPositiveButton("Autorizar",(d,w)->approved.set(true))
                .setNegativeButton("Rechazar",null).create();
            tlsDialog.setOnDismissListener(d->done.countDown());
            tlsDialog.show();mark("RFCOMM_TLS_APPROVAL_REQUIRED");
        });
        try{return done.await(20,TimeUnit.SECONDS) && approved.get() && !a.stopped;}
        catch(InterruptedException interrupted){Thread.currentThread().interrupt();return false;}
    }
    private void start(boolean host){start(host,false,null);}
    private void start(boolean host,boolean tls,String invite){
        if(active!=null||inquiry){mark("BUSY");return;}
        if(!adapter.isEnabled()){mark("ADAPTER_NOT_ON");return;}
        final BluetoothDevice p=expectedBond(host?GUEST:HOST);
        if(p==null || (!host && !p.equals(peer()))){
            mark("BOND_REQUIRED");return;
        }
        final Attempt a=new Attempt();active=a;
        mark(tls?"RFCOMM_TLS_START":host?"HOST_START":"CLIENT_START");
        main.postDelayed(()->{
            if(active!=a)return;
            stop();mark("RFCOMM_TIMEOUT");
        },host?90000:(tls?60000:25000));
        new Thread(()->{
            String finalStatus="RFCOMM_SETUP_FAILED";
            try{
                if(host){
                    try(ClassicAndroidTls.Host identity=tls?new ClassicAndroidTls.Host():null;
                        BluetoothServerSocket socket=a.own(adapter.listenUsingRfcommWithServiceRecord(
                                "Maker Classic Lab",tls?TLS_SERVICE:SERVICE))){
                        if(tls){
                            if(ciHandoff()){
                                try(OutputStream secret=openFileOutput("ci-invite-out",MODE_PRIVATE)){
                                    secret.write(identity.invite().getBytes(java.nio.charset.StandardCharsets.US_ASCII));
                                }
                            }else displayInvite(a,identity.invite());
                        }
                        stage(a,tls?"RFCOMM_TLS_LISTENING":"RFCOMM_LISTENING");
                        try(BluetoothSocket peerSocket=a.own(socket.accept(85000))){
                            BluetoothDevice remote=peerSocket.getRemoteDevice();
                            if(!p.equals(remote) || remote.getBondState()!=BluetoothDevice.BOND_BONDED)
                                throw new IOException("Unexpected peer bond");
                            stage(a,tls?"RFCOMM_TLS_ACCEPTED_BONDED":"RFCOMM_ACCEPTED_BONDED");
                            finalStatus=tls?"RFCOMM_TLS_EXCHANGE_FAILED":"RFCOMM_BYTES_MISMATCH_OR_IO";
                            if(tls)markAsyncMetric(identity.exchange(peerSocket.getInputStream(),peerSocket.getOutputStream(),
                                     peerSocket,()->approveTls(a),ciHandoff(),nativeFixture()?this:null),true);
                            else ProbeProtocol.server(new DataInputStream(peerSocket.getInputStream()),
                                new DataOutputStream(peerSocket.getOutputStream()),new SecureRandom());
                        }
                    }
                }else{
                    if(adapter.isDiscovering())adapter.cancelDiscovery();
                    try(BluetoothSocket socket=a.own(p.createRfcommSocketToServiceRecord(tls?TLS_SERVICE:SERVICE))){
                        socket.connect();stage(a,tls?"RFCOMM_TLS_CONNECTED_BONDED":"RFCOMM_CONNECTED_BONDED");
                        finalStatus=tls?"RFCOMM_TLS_EXCHANGE_FAILED":"RFCOMM_BYTES_MISMATCH_OR_IO";
                        if(tls)markAsyncMetric(ClassicAndroidTls.guest(invite,socket.getInputStream(),
                                socket.getOutputStream(),socket,ciHandoff(),nativeFixture()?this:null),false);
                        else ProbeProtocol.client(new DataInputStream(socket.getInputStream()),
                            new DataOutputStream(socket.getOutputStream()),new SecureRandom());
                    }
                }
                finalStatus=tls?(nativeFixture()?
                        (host?"RFCOMM_NATIVE_OK_HOST":"RFCOMM_NATIVE_OK_GUEST"):ciHandoff()?
                        (host?"RFCOMM_TLS_ASYNC_OK_HOST":"RFCOMM_TLS_ASYNC_OK_GUEST"):
                        (host?"RFCOMM_TLS_OK_HOST":"RFCOMM_TLS_OK_GUEST")):
                                (host?"RFCOMM_OK_HOST":"RFCOMM_OK_GUEST");
            }catch(SecurityException denied){finalStatus="PERMISSION_REJECTED";}
            catch(Exception failure){/* stage plus fixed result; no peer identifiers or invite */}
            final String result=finalStatus;
            main.post(()->{if(active==a){stop();mark(result);}});
        },"classic-lab").start();
    }
    private void markAsyncMetric(long us,boolean host){
        if(us>=0)Log.i(TAG,(nativeFixture()?"NATIVE_RFCOMM_TLS_8_TRANSFERS_":"ASYNC_RFCOMM_TLS_100_ROUNDS_")
            +(host?"HOST":"GUEST")+" "+us+"us");
    }
    private void stage(Attempt a,String value){main.post(()->{if(active==a)mark(value);});}
    private void stop(){
        ++scanEpoch;
        Attempt a=active;active=null;if(a!=null)a.close();
        if(tlsDialog!=null){tlsDialog.dismiss();tlsDialog=null;}
        if(inquiry&&permitted())try{adapter.cancelDiscovery();}catch(SecurityException ignored){}
        inquiry=false;
    }
    @Override public void onDestroy(){
        stop();main.removeCallbacksAndMessages(null);
        if(registered)unregisterReceiver(events);
        super.onDestroy();
    }
}
