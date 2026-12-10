package com.gitsnup.mgbaandroid.linklab;

/** Pure policy for a prospective Android USB IP path. No device or socket access. */
final class UsbIpRoute {
    // Android NetworkCapabilities.TRANSPORT_USB (API 31).
    static final int USB=8;
    final long handle;
    final String link;
    final int source,prefix,peer;

    private UsbIpRoute(long handle,String link,int source,int prefix,int peer){
        this.handle=handle;this.link=link;this.source=source;this.prefix=prefix;this.peer=peer;
    }

    static UsbIpRoute select(long handle,String link,int[] transports,int[] addresses,int[] prefixes,int peer){
        if(handle==0||link==null||link.isEmpty()||transports==null||transports.length!=1||transports[0]!=USB||
            addresses==null||prefixes==null||addresses.length!=prefixes.length||!privateV4(peer))return null;
        UsbIpRoute selected=null;
        for(int i=0;i<addresses.length;i++){
            int local=addresses[i],prefix=prefixes[i];
            if(prefix<1||prefix>31||!privateV4(local))continue;
            int mask=-1<<(32-prefix),net=local&mask;
            if((peer&mask)!=net)continue;
            // /31 is point-to-point (RFC 3021); on other subnets, reject
            // network and broadcast addresses for both local and peer.
            if(local==peer||prefix<31&&(local==net||local==(net|~mask)||peer==net||peer==(net|~mask)))return null;
            if(selected!=null)return null; // multiple matching OS source addresses are ambiguous
            selected=new UsbIpRoute(handle,link,local,prefix,peer);
        }
        return selected;
    }

    boolean stillSelected(long handle,String link,int[] transports,int[] addresses,int[] prefixes){
        UsbIpRoute now=select(handle,link,transports,addresses,prefixes,peer);
        return now!=null&&this.handle==now.handle&&this.link.equals(now.link)&&
            this.source==now.source&&this.prefix==now.prefix;
    }

    private static boolean privateV4(int ip){
        return (ip>>>24)==10||(ip>>>20)==0xac1||(ip>>>16)==0xc0a8;
    }
}
