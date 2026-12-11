package com.gitsnup.mgbaandroid.linklab;

final class UsbIpLeaseTest {
    private static final long EPOCH=7,HANDLE=37;
    private static final int LOCAL=UsbIpRouteTest.local,PEER=UsbIpRouteTest.peer;
    private static final int[] USB={UsbIpRoute.USB},WIFI={1},ADDRESS={LOCAL},PREFIX={24};
    private static final class Owner implements UsbIpLease.UsbOwner {
        int admitted,retired;
        final Object wifiSession=new Object();
        Object wifiCurrent=wifiSession;
        UsbIpRoute current;
        @Override public void admitUsb(UsbIpRoute route){admitted++;current=route;}
        @Override public void retireUsb(){retired++;current=null;}
        void expect(int a,int r,String why){
            UsbIpRouteTest.check(admitted==a && retired==r && wifiCurrent==wifiSession,why);
        }
    }
    private static void props(UsbIpLease lease,long epoch,long handle){
        lease.onLinkProperties(epoch,handle,"fixture",ADDRESS,PREFIX);
    }
    private static UsbIpLease active(Owner o){
        UsbIpLease lease=new UsbIpLease(EPOCH,HANDLE,PEER,o);
        lease.onAvailable(EPOCH,HANDLE);
        lease.onCapabilities(EPOCH,HANDLE,USB);
        props(lease,EPOCH,HANDLE);
        return lease;
    }
    public static void main(String[] args){
        Owner o=new Owner();
        UsbIpLease lease=new UsbIpLease(EPOCH,HANDLE,PEER,o);
        lease.onCapabilities(EPOCH,HANDLE,USB);
        props(lease,EPOCH,HANDLE);
        o.expect(0,0,"out-of-order capabilities cannot admit before availability");
        lease.onAvailable(EPOCH,HANDLE);
        props(lease,EPOCH,HANDLE);
        o.expect(0,0,"availability and props alone still do not admit");
        lease.onCapabilities(EPOCH-1,HANDLE,USB);
        lease.onCapabilities(EPOCH,HANDLE+1,USB);
        props(lease,EPOCH,HANDLE);
        o.expect(0,0,"earlier generation and other handle may not attest USB");
        lease.onCapabilities(EPOCH,HANDLE,USB);
        o.expect(0,0,"must wait for fresh props after selected capability");
        props(lease,EPOCH,HANDLE+1);
        props(lease,EPOCH-1,HANDLE);
        o.expect(0,0,"mixed generation cannot fill missing props");
        props(lease,EPOCH,HANDLE);
        props(lease,EPOCH,HANDLE);
        o.expect(1,0,"exact coherent route admits only once");
        UsbIpRouteTest.check(o.current.handle==HANDLE && o.current.source==LOCAL,"owner uses selected route");
        lease.onLost(EPOCH-1,HANDLE);
        lease.onLost(EPOCH,HANDLE+1);
        lease.onCapabilities(EPOCH,HANDLE+1,WIFI);
        o.expect(1,0,"stale or Wi-Fi callback cannot retire USB");
        lease.onLost(EPOCH,HANDLE);
        lease.onLost(EPOCH,HANDLE);
        lease.onAvailable(EPOCH,HANDLE);
        lease.onCapabilities(EPOCH,HANDLE,USB);
        props(lease,EPOCH,HANDLE);
        o.expect(1,1,"USB loss closes once and retired generations cannot rearm");

        Owner sameSubnet=new Owner();
        UsbIpLease denied=new UsbIpLease(EPOCH,HANDLE,PEER,sameSubnet);
        denied.onAvailable(EPOCH,HANDLE);
        denied.onCapabilities(EPOCH,HANDLE,WIFI);
        props(denied,EPOCH,HANDLE);
        denied.onCapabilities(EPOCH,HANDLE,USB);
        props(denied,EPOCH,HANDLE);
        sameSubnet.expect(0,0,"Wi-Fi substitute rejected even for identical on-link peer and local IPv4");
        Owner changed=new Owner();
        UsbIpLease changedLease=active(changed);
        changedLease.onLinkProperties(EPOCH,HANDLE,"fixture-replaced",ADDRESS,PREFIX);
        changed.expect(1,1,"selected link properties change retires only USB lease");
        Owner switched=new Owner();
        UsbIpLease switchedLease=active(switched);
        switchedLease.onCapabilities(EPOCH,HANDLE,WIFI);
        switched.expect(1,1,"selected network loses USB designation; no fallback");
        System.out.println("PASS USB callback lease ordering, exact handle/generation, no Wi-Fi fallback, and scoped loss");
    }
}
