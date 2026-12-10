package com.gitsnup.mgbaandroid;

import android.app.Activity;
import android.net.*;
import android.os.Bundle;
import android.widget.*;
import java.net.InetAddress;
import java.net.Inet4Address;
import java.util.ArrayList;
import java.util.List;

/** Disposable Activity wrapping unchanged production presence/UI classes, no Player or ROM. */
public final class LinkPresenceProbeActivity extends Activity {
    private DirectLanPresencePanel panel;
    private TextView notice;
    private boolean active;
    static void trace(String phase){android.util.Log.i("MakerPresenceProbe",phase+" "+android.os.SystemClock.elapsedRealtime());}
    private static final class Local {
        final Network network;
        final LinkAddress address;
        Local(Network n,LinkAddress a){network=n;address=a;}
        boolean accepts(InetAddress peer){
            return peer instanceof Inet4Address&&peer.isSiteLocalAddress()&&
                   new IpPrefix(address.getAddress(),address.getPrefixLength()).contains(peer);
        }
    }
    private List<Local> available(){
        ArrayList<Local> result=new ArrayList<>();
        ConnectivityManager conn=getSystemService(ConnectivityManager.class);
        for(Network n:conn.getAllNetworks()){
            NetworkCapabilities c=conn.getNetworkCapabilities(n);
            LinkProperties props=conn.getLinkProperties(n);
            if(c==null||props==null||!c.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)||
                    c.hasTransport(NetworkCapabilities.TRANSPORT_VPN)||!"wlan0".equals(props.getInterfaceName()))continue;
            for(LinkAddress address:props.getLinkAddresses()){
                if(address.getAddress() instanceof Inet4Address&&address.getAddress().isSiteLocalAddress()&&
                   address.getPrefixLength()>0)result.add(new Local(n,address));
            }
        }
        return result;
    }
    private boolean remains(Local original){
        if(!active||isDestroyed()||isFinishing())return false;
        List<Local> now=available();
        return now.size()==1&&now.get(0).network.equals(original.network)&&now.get(0).address.equals(original.address);
    }
    private void open(boolean advertise){
        trace(advertise?"ANNOUNCE_CLICK":"SEARCH_CLICK");
        List<Local> wifi=available();
        if(!active||wifi.size()!=1){
            trace(!active?"WIFI_INACTIVE":wifi.isEmpty()?"WIFI_ZERO_CANDIDATES":"WIFI_MULTIPLE_CANDIDATES");
            notice.setText("No hay una única Wi-Fi válida");return;
        }
        trace("WIFI_UNIQUE");
        if(panel!=null)panel.stop();
        Local chosen=wifi.get(0);
        panel=new DirectLanPresencePanel(this,chosen.network,chosen.address.getAddress(),
            chosen::accepts,()->remains(chosen),
            ()->notice.setText("Handoff explícito invitado; no hay partida"),
            ()->notice.setText("Handoff explícito anfitrión; no hay partida"));
        panel.show(advertise);
    }
    @Override public void onCreate(Bundle state){
        super.onCreate(state);
        LinearLayout area=new LinearLayout(this);
        area.setOrientation(LinearLayout.VERTICAL);
        notice=new TextView(this);
        notice.setText("Laboratorio de presencia Wi-Fi");
        area.addView(notice);
        Button find=new Button(this);find.setText("Buscar personas");find.setAllCaps(false);
        Button announce=new Button(this);announce.setText("Mostrarme disponible");announce.setAllCaps(false);
        area.addView(find);area.addView(announce);
        find.setOnClickListener(v->open(false));announce.setOnClickListener(v->open(true));
        setContentView(area);
    }
    @Override public void onResume(){super.onResume();active=true;}
    @Override public void onPause(){
        active=false;
        if(panel!=null){panel.stop();panel=null;}
        super.onPause();
    }
}
