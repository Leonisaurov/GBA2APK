package com.gitsnup.mgbaandroid;

import java.util.concurrent.atomic.AtomicReference;

public final class UsbRouteLeaseTest {
    private static final int LOCAL=0xc0a83102,PEER=0xc0a83103;
    private static final UsbRouteLease.Route ROUTE=observed("usb0",24,new UsbRouteLease.Path("usb0",LOCAL,24,false,true));
    private static final String NET="route-net-17",OTHER="route-net-18";
    private static int checks;
    private static UsbRouteLease.Route observed(String iface,int prefix,UsbRouteLease.Path... paths){
        return new UsbRouteLease.Route(iface,LOCAL,prefix,java.util.Arrays.asList(paths));
    }
    private static void check(boolean ok,String detail){checks++;if(!ok)throw new AssertionError(detail);}
    private static void observe(UsbRouteLease<String> g,UsbRouteLease.Ticket<String> t){
        g.capabilities(t,NET,true);g.address(t,NET,ROUTE);g.blocked(t,NET,false);
    }
    public static void main(String[] args)throws InterruptedException{
        check(UsbRouteLease.onlyTransport(8,i->i==8),"exclusive USB refused");
        check(!UsbRouteLease.onlyTransport(8,i->i==1),"Wi-Fi accepted as USB");
        check(!UsbRouteLease.onlyTransport(8,i->i==8||i==4),"USB+VPN accepted");
        check(!UsbRouteLease.onlyTransport(8,i->i==8||i==63),"unknown transport accepted");
        UsbRouteLease<String> g=new UsbRouteLease<>();
        int[] stopped={0},closed={0},admitted={0};
        Runnable retire=()->stopped[0]++,close=()->closed[0]++,start=()->admitted[0]++;
        check(g.select(NET,ROUTE,false,retire)==null,"implicit consent");
        UsbRouteLease.Ticket<String> a=g.select(NET,ROUTE,true,retire);
        check(g.select(OTHER,ROUTE,true,retire)==null,"silently replaced an outstanding lease");
        g.capabilities(a,NET,true);
        check(!g.ready(a,NET,PEER),"capability alone");
        g.address(a,OTHER,ROUTE);
        g.blocked(a,NET,false);
        check(!g.ready(a,NET,PEER),"address from another network");
        g.address(a,NET,ROUTE);
        check(g.ready(a,NET,PEER),"never became ready");
        for(int peer:new int[]{LOCAL,0xc0a83100,0xc0a831ff,0xc0a83202,0x08080808})
            check(!g.ready(a,NET,peer),"unowned peer "+peer);
        g.lost(a,OTHER);
        check(g.ready(a,NET,PEER),"different network loss stopped the link");
        check(!g.handoff(a,NET,PEER,false,start,close)&&closed[0]==1&&admitted[0]==0,"stale consent admitted");
        g.lost(a,NET);
        check(stopped[0]==1&&!g.ready(a,NET,PEER),"selected route loss ignored");
        observe(g,a);
        g.lost(a,NET);
        check(stopped[0]==1&&!g.ready(a,NET,PEER),"old lease resurrected or closed twice");
        UsbRouteLease.Ticket<String> b=g.select(NET,ROUTE,true,retire);
        observe(g,b);
        g.lost(a,NET);
        g.blocked(a,NET,true);
        g.address(a,NET,null);
        g.capabilities(a,NET,false);
        check(stopped[0]==1&&g.ready(b,NET,PEER),"stale callback affected successor with same route identity");
        check(!g.handoff(a,NET,PEER,true,start,close)&&closed[0]==2&&admitted[0]==0,"late handshake crossed owners");
        check(g.handoff(b,NET,PEER,true,start,close)&&admitted[0]==1,"valid replacement failed to admit");
        check(!g.handoff(b,NET,PEER,true,start,close)&&closed[0]==3&&admitted[0]==1,"duplicate stream admitted");
        AtomicReference<Throwable> wrongThread=new AtomicReference<>();
        Thread worker=new Thread(()->{try{g.lost(b,NET);}catch(Throwable t){wrongThread.set(t);}});
        worker.start();worker.join();
        check(wrongThread.get() instanceof IllegalStateException&&g.ready(b,NET,PEER),"wrong owner mutated route");
        g.blocked(b,NET,true);
        check(stopped[0]==2&&!g.ready(b,NET,PEER),"OS access block did not retire live route");
        g.blocked(b,NET,false);
        check(!g.ready(b,NET,PEER),"unblock resurrected live consent");
        UsbRouteLease.Ticket<String> c=g.select(NET,ROUTE,true,retire);
        observe(g,c);g.address(c,NET,observed("usb1",24,new UsbRouteLease.Path("usb1",LOCAL,24,false,true)));
        check(stopped[0]==3&&!g.ready(c,NET,PEER),"interface retargeting admitted");
        UsbRouteLease.Ticket<String> d=g.select(NET,ROUTE,true,retire);
        observe(g,d);g.address(d,NET,observed("usb0",25,new UsbRouteLease.Path("usb0",LOCAL,25,false,true)));
        check(stopped[0]==4&&!g.ready(d,NET,PEER),"prefix retargeting admitted");
        UsbRouteLease.Ticket<String> e=g.select(NET,ROUTE,true,retire);
        observe(g,e);g.capabilities(e,NET,false);
        check(stopped[0]==5&&!g.ready(e,NET,PEER),"non USB/mixed fallback not refused");
        UsbRouteLease.Ticket<String> f=g.select(NET,ROUTE,true,retire);
        observe(g,f);g.retire(f);
        check(stopped[0]==6&&!g.handoff(f,NET,PEER,true,start,close)&&closed[0]==4,"Home/cancel handoff retained");
        UsbRouteLease.Path direct=new UsbRouteLease.Path("usb0",LOCAL,24,false,true);
        UsbRouteLease.Path defaultGateway=new UsbRouteLease.Path("usb0",0,0,true,true);
        UsbRouteLease.Path defaultOnLink=new UsbRouteLease.Path("usb0",0,0,false,true);
        UsbRouteLease.Path redirected=new UsbRouteLease.Path("usb0",PEER,32,true,true);
        UsbRouteLease.Path unreachable=new UsbRouteLease.Path("usb0",PEER,32,false,false);
        UsbRouteLease.Path foreign=new UsbRouteLease.Path("wlan0",PEER,32,false,true);
        UsbRouteLease.Path tied=new UsbRouteLease.Path("wlan0",LOCAL,24,false,true);
        UsbRouteLease.Path directHost=new UsbRouteLease.Path("usb0",PEER,32,false,true);
        check(!observed("usb0",24).permitsPeer(PEER),"IPv4 subnet alone accepted");
        check(!observed("usb0",24,defaultGateway).permitsPeer(PEER),"ordinary default gateway accepted");
        check(!observed("usb0",24,defaultOnLink).permitsPeer(PEER),"on-link default accepted without local route");
        check(observed("usb0",24,direct,defaultGateway).permitsPeer(PEER),"exact direct path not selected over unrelated default");
        check(!observed("usb0",24,direct,redirected).permitsPeer(PEER),"more-specific gateway ignored");
        check(!observed("usb0",24,direct,unreachable).permitsPeer(PEER),"unreachable peer override ignored");
        check(!observed("usb0",24,direct,foreign).permitsPeer(PEER),"foreign interface own peer override ignored");
        check(!observed("usb0",24,direct,tied).permitsPeer(PEER),"equal-ranked ambiguous paths accepted");
        check(observed("usb0",24,direct,directHost).permitsPeer(PEER),"direct host path falsely refused");
        check(!observed("usb0",24,direct,new UsbRouteLease.Path(null,PEER,32,false,true)).permitsPeer(PEER),
              "missing interface accepted");
        check(observed("usb0",24,direct,defaultGateway).equals(observed("usb0",24,defaultGateway,direct)),
              "same routes reordered treated as change");
        UsbRouteLease.Ticket<String> routeMutation=g.select(NET,ROUTE,true,retire);
        observe(g,routeMutation);
        check(g.ready(routeMutation,NET,PEER),"test route lease not prepared");
        g.address(routeMutation,NET,observed("usb0",24,defaultGateway));
        check(!g.ready(routeMutation,NET,PEER)&&stopped[0]==7,"same interface/address but changed route did not revoke");
        System.out.println("LINK_USB_ROUTE_LEASE_HOST_OK checks="+checks);
    }
}
