package com.gitsnup.mgbaandroid;

import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.RouteInfo;
import java.net.Inet4Address;

/** SDK35 lab adapter; register on a single owner Handler and unregister on ticket retirement. */
final class UsbRouteObserver extends ConnectivityManager.NetworkCallback {
    private final UsbRouteLease<Network> owner;
    private final UsbRouteLease.Ticket<Network> ticket;
    UsbRouteObserver(UsbRouteLease<Network> owner,UsbRouteLease.Ticket<Network> ticket){
        this.owner=owner;this.ticket=ticket;
    }
    // No getActiveNetwork, socket fallback, or synchronous capability query in callbacks.
    @Override public void onCapabilitiesChanged(Network n,NetworkCapabilities capabilities){
        owner.capabilities(ticket,n,UsbRouteLease.onlyTransport(NetworkCapabilities.TRANSPORT_USB,capabilities::hasTransport));
    }
    @Override public void onLinkPropertiesChanged(Network n,LinkProperties props){
        owner.address(ticket,n,from(props));
    }
    @Override public void onBlockedStatusChanged(Network n,boolean blocked){owner.blocked(ticket,n,blocked);}
    @Override public void onLost(Network n){owner.lost(ticket,n);}

    private static int v4(Inet4Address address){
        int bits=0;
        for(byte octet:address.getAddress())bits=(bits<<8)|(octet&255);
        return bits;
    }
    static UsbRouteLease.Route from(LinkProperties p){
        java.util.List<UsbRouteLease.Path> routes=new java.util.ArrayList<>();
        for(RouteInfo r:p.getRoutes()){
            java.net.InetAddress destination=r.getDestination().getAddress();
            if(!(destination instanceof Inet4Address))continue;
            routes.add(new UsbRouteLease.Path(r.getInterface(),v4((Inet4Address)destination),
                r.getDestination().getPrefixLength(),r.hasGateway(),r.getType()==RouteInfo.RTN_UNICAST));
        }
        UsbRouteLease.Route selected=null;
        for(LinkAddress a:p.getLinkAddresses()){
            if(!(a.getAddress() instanceof Inet4Address))continue;
            if(selected!=null)return null;
            try{selected=new UsbRouteLease.Route(p.getInterfaceName(),v4((Inet4Address)a.getAddress()),a.getPrefixLength(),routes);}
            catch(IllegalArgumentException refusal){return null;}
        }
        return selected;
    }
}
