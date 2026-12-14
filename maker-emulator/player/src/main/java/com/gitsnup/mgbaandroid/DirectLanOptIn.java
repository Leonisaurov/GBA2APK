package com.gitsnup.mgbaandroid;

import java.net.Inet4Address;
import java.net.InetAddress;

/** Preference is scoped to the installed game. Enabling is not a network action. */
final class DirectLanOptIn {
    private boolean enabled;

    DirectLanOptIn(boolean persisted) { enabled=persisted; }
    boolean isEnabled() { return enabled; }
    void setEnabled(boolean value) { enabled=value; }
    boolean permits(boolean foreground) { return enabled&&foreground; }

    static boolean sameEndpoint(Object selectedNetwork,InetAddress selectedAddress,int selectedPrefix,
                                Object currentNetwork,InetAddress currentAddress,int currentPrefix){
        return selectedNetwork!=null&&selectedNetwork.equals(currentNetwork)&&
            selectedAddress!=null&&selectedAddress.equals(currentAddress)&&
            selectedPrefix>0&&selectedPrefix<=32&&selectedPrefix==currentPrefix;
    }

    static boolean sameSubnet(InetAddress ours,int prefix,InetAddress peer){
        if(!(ours instanceof Inet4Address)||!(peer instanceof Inet4Address)||
           !ours.isSiteLocalAddress()||!peer.isSiteLocalAddress()||prefix<=0||prefix>32||
           ours.equals(peer))return false;
        byte[] a=ours.getAddress(),b=peer.getAddress();
        for(int i=0;i<4&&prefix>0;i++,prefix-=8){
            int mask=0xff<<(8-Math.min(prefix,8))&0xff;
            if((a[i]&mask)!=(b[i]&mask))return false;
        }
        return true;
    }
}
