package com.gba2apk.game;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.util.Log;
import android.widget.TextView;
import java.io.Closeable;
import java.io.IOException;
import java.net.InetAddress;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;

/** Synthetic CI endpoint. No cartridge, emulator inside the APK, or game UI. */
public final class AndroidLanProbe extends Activity {
    private static final String TAG="GBA2APK-LINK-CI";
    private static final int HOST=0x12a5,GUEST=0xb649;
    private final LinkAttempt attempt=new LinkAttempt();
    private final AtomicBoolean started=new AtomicBoolean();
    private volatile LanDiscoveryPolicy.Consent consent;
    private volatile LinkMailbox active;
    private LanDiscovery discovery;
    private TextView text;
    private String expected;
    private boolean selected;

    private void report(String message){
        Log.i(TAG,message);
        runOnUiThread(()->text.setText(message));
    }
    private void fail(Throwable error){Log.e(TAG,"FAIL "+error,error);}
    private void close(Closeable c){if(c!=null)try{c.close();}catch(IOException ignored){}}
    private void worker(Runnable r){Thread t=new Thread(r,"gba-ci-worker");t.setDaemon(true);t.start();}

    @Override public void onCreate(Bundle saved){
        super.onCreate(saved);text=new TextView(this);setContentView(text);command(getIntent());
    }
    @Override protected void onNewIntent(Intent intent){super.onNewIntent(intent);command(intent);}
    private void command(Intent command){
        String role=command.getStringExtra("role");
        if("approve".equals(role)){
            LanDiscoveryPolicy.Consent decision=consent;
            if(decision==null){fail(new IOException("No pending connection to approve"));return;}
            decision.decide(true);return;
        }
        if(!started.compareAndSet(false,true))return;
        discovery=new LanDiscovery(this,message->report("RESOLVE_DIAGNOSTIC "+message));
        try {
            InetAddress local=discovery.wifiAddress();
            report("WIFI "+local.getHostAddress());
            if("host".equals(role))host(local);
            else if("guest".equals(role)){
                expected=LanDiscoveryPolicy.id(LanDiscoveryPolicy.TYPE,command.getStringExtra("service"));
                if(expected==null)throw new IOException("No explicitly selected service");
                discovery.browse(events);
            } else throw new IOException("Unknown probe role");
        } catch(Exception e){fail(e);}
    }
    private final LanDiscovery.Events events=new LanDiscovery.Events(){
        public void onAdvertised(String id){report("ADVERTISED "+id);}
        public void onOffers(List<LanDiscovery.Offer> offers){
            for(LanDiscovery.Offer offer:offers){
                String id=LanDiscoveryPolicy.id(LanDiscoveryPolicy.TYPE,offer.label);
                if(selected||expected==null||!expected.equals(id))continue;
                selected=true;report("FOUND "+id);
                discovery.resolve(offer,new LanDiscovery.Resolve(){
                    public void onError(String message){AndroidLanProbe.this.fail(new IOException(message));}
                    public void onResolved(InetAddress address,int port){
                        report("RESOLVED "+address.getHostAddress()+":"+port);
                        worker(()->{
                            try{round(discovery.connect(address,port,8000,attempt),true);}
                            catch(Exception e){fail(e);}
                        });
                    }
                });
            }
        }
        public void onError(String message){fail(new IOException(message));}
    };
    private void host(InetAddress local)throws IOException{
        TcpLink.Listener listener=attempt.own(TcpLink.listen(local,0));
        discovery.advertise(listener.port(),events);
        worker(()->{
            try(TcpLink.Listener ignored=listener){
                TcpLink.Incoming incoming=listener.acceptPeer(60000);
                try(LinkConnection wire=attempt.completed(incoming.connection)){
                    if(!discovery.isLocalPeer(incoming.peer))throw new IOException("Peer not on selected Wi-Fi");
                    consent=new LanDiscoveryPolicy.Consent(20000);
                    report("PENDING "+incoming.peer.getHostAddress());
                    if(!consent.await())throw new IOException("Host did not consent");
                    wire.send(LanDiscoveryPolicy.approval());
                    report("APPROVED");
                    round(wire,false);
                }
            }catch(Exception e){fail(e);}
        });
    }
    private void round(LinkConnection wire, boolean child)throws Exception{
        attempt.completed(wire);
        if(!attempt.take(wire)){close(wire);throw new IOException("Link cancelled");}
        try(LinkMailbox mailbox=new LinkMailbox(wire)){
            active=mailbox;
            MultiplayerSerial serial=new MultiplayerSerial(child);
            MultiplayerSession session=new MultiplayerSession(serial,child,mailbox);
            serial.writeControl(MultiplayerSerial.MODE|MultiplayerSerial.IRQ);
            serial.writeSend(child?GUEST:HOST);
            boolean sent=false,complete=false;
            long until=System.nanoTime()+20_000_000_000L;
            while(System.nanoTime()-until<0 && session.isLive()){
                session.pump();
                if(!child && serial.ready() && !sent){
                    if(!session.startRound())throw new IOException("Host could not start");
                    sent=true;
                }
                if(!complete && serial.takeInterrupt()){
                    if(serial.readReceive(0)!=HOST||serial.readReceive(1)!=GUEST||
                        (serial.readControl()&MultiplayerSerial.ERROR)!=0)
                        throw new IOException("Wrong received words or transfer status");
                    report("PASS "+(child?"GUEST":"HOST")+" 12a5 b649");
                    complete=true;
                    if(child)return;
                }
                // Host must not close before the writer sends COMMIT.
                if(complete&&!mailbox.isOpen())return;
                Thread.sleep(5);
            }
            if(!complete)throw new IOException("Multiplayer round did not retire");
        }finally{active=null;}
    }
    @Override protected void onDestroy(){
        if(consent!=null)consent.decide(false);
        if(discovery!=null)discovery.close();
        Closeable pending=attempt.cancel();LinkMailbox mailbox=active;
        worker(()->{close(pending);close(mailbox);});
        super.onDestroy();
    }
}
