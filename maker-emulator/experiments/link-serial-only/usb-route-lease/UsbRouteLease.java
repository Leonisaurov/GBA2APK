package com.gitsnup.mgbaandroid;

import java.util.Objects;

/** USB-IP only: one explicitly selected IPv4 route; no default routing or reconnection. */
final class UsbRouteLease<N> {
    static final class Route {
        final String iface;
        final int addr,prefix;
        Route(String iface,int addr,int prefix){
            if(iface==null||iface.isEmpty()||prefix<1||prefix>30||!privateAddress(addr))
                throw new IllegalArgumentException("Expected a directly addressed private IPv4 route");
            int host=addr&~mask(prefix);
            if(host==0||host==~mask(prefix))throw new IllegalArgumentException("Not a host address");
            this.iface=iface;this.addr=addr;this.prefix=prefix;
        }
        private static int mask(int n){return -1<<(32-n);}
        private static boolean privateAddress(int ip){
            return (ip>>>24)==10||(ip>>>20)==0xac1||(ip>>>16)==0xc0a8;
        }
        boolean permitsPeer(int peer){
            int host=peer&~mask(prefix);
            return privateAddress(peer)&&peer!=addr&&host!=0&&host!=~mask(prefix)
                &&((peer^addr)&mask(prefix))==0;
        }
        @Override public boolean equals(Object other){
            if(!(other instanceof Route))return false;
            Route r=(Route)other;
            return addr==r.addr&&prefix==r.prefix&&iface.equals(r.iface);
        }
        @Override public int hashCode(){return Objects.hash(iface,addr,prefix);}
    }
    static final class Ticket<N> {
        final N network;
        final Route route;
        final Runnable retire;
        private boolean usb,exact,unblocked,admitted;
        private Ticket(N n,Route route,Runnable retire){network=n;this.route=route;this.retire=retire;}
    }
    // Public SDK35 hasTransport returns false outside AOSP's valid transport IDs.
    // Do not use hidden getTransportTypes or a hardcoded Wi-Fi-only exclusion.
    static boolean onlyTransport(int expected,java.util.function.IntPredicate hasTransport){
        if(expected<0||expected>=Long.SIZE||!hasTransport.test(expected))return false;
        for(int candidate=0;candidate<Long.SIZE;candidate++)
            if(candidate!=expected&&hasTransport.test(candidate))return false;
        return true;
    }
    private final Thread owner=Thread.currentThread();
    private Ticket<N> current;

    private void assertOwner(){
        if(Thread.currentThread()!=owner)throw new IllegalStateException("Route lease requires one owner thread");
    }
    Ticket<N> select(N candidate,Route selected,boolean explicitForegroundConsent,Runnable retire){
        assertOwner();
        if(!explicitForegroundConsent||candidate==null||selected==null||retire==null||current!=null)return null;
        return current=new Ticket<>(candidate,selected,retire);
    }
    private boolean ours(Ticket<N> t,N network){return t!=null&&t==current&&t.network.equals(network);}
    boolean ready(Ticket<N> t,N network,int peer){
        assertOwner();
        return ours(t,network)&&t.usb&&t.exact&&t.unblocked&&t.route.permitsPeer(peer);
    }
    void capabilities(Ticket<N> t,N network,boolean usbOnly){
        assertOwner();
        if(!ours(t,network))return;
        if(usbOnly)t.usb=true;else retire(t);
    }
    void address(Ticket<N> t,N network,Route r){
        assertOwner();
        if(!ours(t,network))return;
        if(t.route.equals(r))t.exact=true;else retire(t);
    }
    void blocked(Ticket<N> t,N network,boolean blocked){
        assertOwner();
        if(!ours(t,network))return;
        if(blocked)retire(t);else t.unblocked=true;
    }
    void lost(Ticket<N> t,N network){
        assertOwner();
        if(ours(t,network))retire(t);
    }
    void retire(Ticket<N> t){
        assertOwner();
        if(t==null||t!=current)return;
        current=null;
        t.retire.run();
    }
    boolean handoff(Ticket<N> t,N network,int peer,boolean consentStillCurrent,Runnable admit,Runnable closeUnowned){
        assertOwner();
        if(!consentStillCurrent||!ready(t,network,peer)||t.admitted){
            closeUnowned.run();
            return false;
        }
        t.admitted=true;
        admit.run();
        return true;
    }
}
