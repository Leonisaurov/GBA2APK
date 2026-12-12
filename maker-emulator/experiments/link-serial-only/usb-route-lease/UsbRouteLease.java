package com.gitsnup.mgbaandroid;

import java.util.Objects;
import java.util.Collection;
import java.util.Collections;
import java.util.HashSet;
import java.util.Set;

/** USB-IP only: one explicitly selected IPv4 route; no default routing or reconnection. */
final class UsbRouteLease<N> {
    private static int mask(int n){return n==0?0:-1<<(32-n);}
    static final class Path {
        final String iface;
        final int prefix,dest;
        final boolean gateway,unicast;
        Path(String iface,int dest,int prefix,boolean gateway,boolean unicast){
            if(prefix<0||prefix>32)throw new IllegalArgumentException("Invalid IPv4 prefix");
            this.iface=iface;this.dest=dest&mask(prefix);this.prefix=prefix;
            this.gateway=gateway;this.unicast=unicast;
        }
        boolean matches(int address){return (address&mask(prefix))==dest;}
        @Override public boolean equals(Object other){
            if(!(other instanceof Path))return false;
            Path p=(Path)other;
            return dest==p.dest&&prefix==p.prefix&&gateway==p.gateway&&unicast==p.unicast
                &&Objects.equals(iface,p.iface);
        }
        @Override public int hashCode(){return Objects.hash(iface,dest,prefix,gateway,unicast);}
    }
    static final class Route {
        final String iface;
        final int addr,prefix;
        private final Set<Path> paths;
        Route(String iface,int addr,int prefix,Collection<Path> paths){
            if(iface==null||iface.isEmpty()||prefix<1||prefix>30||!privateAddress(addr))
                throw new IllegalArgumentException("Expected a directly addressed private IPv4 route");
            int host=addr&~mask(prefix);
            if(host==0||host==~mask(prefix))throw new IllegalArgumentException("Not a host address");
            this.iface=iface;this.addr=addr;this.prefix=prefix;
            this.paths=Collections.unmodifiableSet(new HashSet<>(paths));
        }
        private static boolean privateAddress(int ip){
            return (ip>>>24)==10||(ip>>>20)==0xac1||(ip>>>16)==0xc0a8;
        }
        boolean permitsPeer(int peer){
            int host=peer&~mask(prefix);
            if(!privateAddress(peer)||peer==addr||host==0||host==~mask(prefix)
                ||((peer^addr)&mask(prefix))!=0)return false;
            int best=-1;
            boolean direct=false;
            for(Path p:paths)if(p.matches(peer)){
                boolean approved=p.prefix>=prefix&&p.unicast&&!p.gateway&&iface.equals(p.iface);
                if(p.prefix>best){best=p.prefix;direct=approved;}
                else if(p.prefix==best)direct&=approved;
            }
            return direct;
        }
        @Override public boolean equals(Object other){
            if(!(other instanceof Route))return false;
            Route r=(Route)other;
            return addr==r.addr&&prefix==r.prefix&&iface.equals(r.iface)&&paths.equals(r.paths);
        }
        @Override public int hashCode(){return Objects.hash(iface,addr,prefix,paths);}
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
