package com.gitsnup.mgbaandroid;

/** Typed, bounded adapter: the native owner sees only GBA cable events. */
final class DirectLanChannel implements DirectLinkOwner.Channel {
    private final DirectLanWire wire;
    DirectLanChannel(DirectLanWire wire){this.wire=wire;}
    @Override public boolean send(DirectLinkOwner.Packet p){
        if(p==null||!p.valid()){close();return false;}
        return wire.send(new DirectLanWire.Event(p.kind,p.epoch,p.round,p.word,p.baud));
    }
    @Override public DirectLinkOwner.Packet poll(){
        DirectLanWire.Event p=wire.poll();
        return p==null?null:new DirectLinkOwner.Packet(p.kind,p.epoch,p.round,p.word,p.baud);
    }
    @Override public boolean isClosed(){return wire.isClosed();}
    @Override public void close(){wire.close();}
}
