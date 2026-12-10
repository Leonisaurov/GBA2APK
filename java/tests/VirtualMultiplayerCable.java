package com.gba2apk.game;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.ArrayDeque;

/** Test-only, virtual-time transport. One tick delivers at most one chunk in each direction. */
final class VirtualMultiplayerCable {
    enum Transport { BLUETOOTH, USB_IP }
    enum Admission { READY, PERMISSION, PAIRING, USB_NETWORK, USB_ADDRESS }
    static final class Device {
        boolean permitted, paired, usbNetwork, usbAddress;
        Admission admit(Transport transport){
            if(!permitted)return Admission.PERMISSION;
            if(transport==Transport.BLUETOOTH)return paired?Admission.READY:Admission.PAIRING;
            if(!usbNetwork)return Admission.USB_NETWORK;
            return usbAddress?Admission.READY:Admission.USB_ADDRESS;
        }
    }
    private static final int MAX_QUEUED=32;
    private static final class Flight {
        final byte[] frame;
        final ByteArrayOutputStream received=new ByteArrayOutputStream();
        final long readyAt;
        int offset;
        Flight(byte[] frame,long readyAt){this.frame=frame;this.readyAt=readyAt;}
    }
    final class Port implements MultiplayerSession.Mailbox {
        private final ArrayDeque<byte[]> received=new ArrayDeque<>();
        private Port remote;
        private final ArrayDeque<Flight> outgoing=new ArrayDeque<>();
        private Port(){}
        @Override public boolean isOpen(){return open;}
        @Override public boolean offer(byte[] payload){
            if(!open||outgoing.size()==MAX_QUEUED)return false;
            try{
                ByteArrayOutputStream stream=new ByteArrayOutputStream();
                try(LinkConnection framing=LinkConnection.over(new ByteArrayInputStream(new byte[0]),stream,()->{})){
                    framing.send(payload);
                }
                outgoing.add(new Flight(stream.toByteArray(),Math.addExact(now,latency)));
                return true;
            }catch(IOException impossible){throw new AssertionError(impossible);}
        }
        @Override public byte[] poll(){return received.poll();}
        int partialBytes(){
            Flight f=remote.outgoing.peek();
            return f==null?0:f.offset;
        }
        private void deliver(){
            Flight f=outgoing.peek();
            if(f==null||now<f.readyAt)return;
            int size=Math.min(chunk,f.frame.length-f.offset);
            f.received.write(f.frame,f.offset,size);
            f.offset+=size;
            if(f.offset!=f.frame.length)return;
            outgoing.remove();
            try(LinkConnection framing=LinkConnection.over(new ByteArrayInputStream(f.received.toByteArray()),new ByteArrayOutputStream(),()->{})){
                if(remote.received.size()==MAX_QUEUED){cut();return;}
                remote.received.add(framing.receive());
            }catch(IOException invalid){cut();}
        }
    }
    private final int latency,chunk;
    private long now;
    private boolean open=true;
    final Port parent=new Port(),child=new Port();
    VirtualMultiplayerCable(Transport transport, Device a,Device b,int latency,int chunk){
        if(a.admit(transport)!=Admission.READY||b.admit(transport)!=Admission.READY)
            throw new IllegalStateException("virtual link not admitted");
        if(latency<1||chunk<1)throw new IllegalArgumentException("virtual cable timing");
        this.latency=latency;this.chunk=chunk;
        parent.remote=child;child.remote=parent;
    }
    void tick(){
        if(!open)return;
        now=Math.incrementExact(now);
        parent.deliver();
        if(open)child.deliver();
    }
    /** An unrecoverable stream break discards queued data, not an invisible datagram loss. */
    void cut(){
        open=false;
        parent.outgoing.clear();child.outgoing.clear();
        parent.received.clear();child.received.clear();
    }
}
