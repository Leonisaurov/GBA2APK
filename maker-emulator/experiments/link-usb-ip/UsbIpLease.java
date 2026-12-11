package com.gitsnup.mgbaandroid.linklab;

/** Host-only model: one serialized, explicitly selected USB Network callback generation. */
final class UsbIpLease {
    interface UsbOwner {
        void admitUsb(UsbIpRoute route);
        void retireUsb();
    }
    private final UsbOwner owner;
    private final long epoch,handle;
    private final int peer;
    private boolean available,capabilities,retired;
    private UsbIpRoute route;

    UsbIpLease(long epoch,long handle,int peer,UsbOwner owner){
        if(epoch<=0 || handle==0 || owner==null)throw new IllegalArgumentException("Invalid USB selection");
        this.epoch=epoch; this.handle=handle; this.peer=peer; this.owner=owner;
    }
    private boolean matches(long generation,long network){
        return !retired && epoch==generation && handle==network;
    }
    void onAvailable(long generation,long network){
        if(matches(generation,network))available=true; // never opens a route
    }
    void onCapabilities(long generation,long network,int[] transports){
        if(!matches(generation,network)||!available)return;
        if(transports==null||transports.length!=1||transports[0]!=UsbIpRoute.USB){
            retire();
            return;
        }
        capabilities=true;
    }
    void onLinkProperties(long generation,long network,String link,int[] addresses,int[] prefixes){
        if(!matches(generation,network)||!available||!capabilities)return;
        int[] exclusiveUsb={UsbIpRoute.USB};
        if(route!=null){
            if(!route.stillSelected(handle,link,exclusiveUsb,addresses,prefixes))retire();
            return;
        }
        UsbIpRoute selected=UsbIpRoute.select(handle,link,exclusiveUsb,addresses,prefixes,peer);
        if(selected==null){retire();return;}
        route=selected;
        owner.admitUsb(route);
    }
    void onLost(long generation,long network){
        if(matches(generation,network))retire();
    }
    private void retire(){
        retired=true;
        if(route!=null){route=null;owner.retireUsb();}
    }
}
