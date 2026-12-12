package com.gitsnup.mgbaandroid;

import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.util.ArrayDeque;
import java.util.Collections;
import java.util.Queue;

/** Real TCP lifecycle receipt; the policy-address translation exists only in this loopback fixture. */
public final class UsbBoundLoopbackTest {
    private static final int LOCAL=0xc0a83102,PEER=0xc0a83103;
    private static final String NETWORK="lab-selected-usb";
    private static final UsbRouteLease.Route ROUTE=new UsbRouteLease.Route("usb0",LOCAL,24,
        Collections.singletonList(new UsbRouteLease.Path("usb0",LOCAL,24,false,true)));
    private static int checks;
    private static void need(boolean yes,String reason){checks++;if(!yes)throw new AssertionError(reason);}
    private static final class Wire implements UsbBoundConnect.Transport{
        final Socket wire=new Socket();
        final InetAddress loopback;
        final int ownPort;
        int closes;
        boolean bound;
        Wire(InetAddress loopback,int ownPort){this.loopback=loopback;this.ownPort=ownPort;}
        @Override public void connect(int peer,int port,int timeout)throws IOException{
            // No fixture DNS/default route or connect to the policy IP. The
            // real loopback test server is the only permissible destination.
            need(bound&&peer==PEER&&port==ownPort,"wrong approved address or connection before bind");
            wire.connect(new InetSocketAddress(loopback,ownPort),timeout);
            wire.setSoTimeout(3000);
            need(wire.getLocalAddress().equals(loopback)&&wire.getInetAddress().equals(loopback),
                "actual TCP socket not exclusively loopback");
        }
        @Override public void close()throws IOException{closes++;wire.close();}
    }
    private static final class Probe implements UsbBoundConnect.Receipt<Wire>{
        Wire accepted;int successes,failures;
        @Override public void established(Wire wire){accepted=wire;successes++;}
        @Override public void failed(IOException e){failures++;}
    }
    private static void observed(UsbRouteLease<String> lease,UsbRouteLease.Ticket<String> ticket){
        lease.capabilities(ticket,NETWORK,true);
        lease.address(ticket,NETWORK,ROUTE);
        lease.blocked(ticket,NETWORK,false);
    }
    private static void drain(Queue<Runnable> q){for(Runnable r;(r=q.poll())!=null;)r.run();}
    public static void main(String[] args)throws Exception{
        InetAddress localhost=InetAddress.getByAddress(new byte[]{127,0,0,1});
        try(ServerSocket server=new ServerSocket()){
            server.bind(new InetSocketAddress(localhost,0));
            server.setSoTimeout(3000);
            int port=server.getLocalPort();
            Queue<Wire> allocated=new ArrayDeque<>();
            UsbRouteLease<String> lease=new UsbRouteLease<>();
            Queue<Runnable> workers=new ArrayDeque<>(),owner=new ArrayDeque<>();
            UsbBoundConnect<String,Wire> dial=new UsbBoundConnect<>(lease,new UsbBoundConnect.Binder<String,Wire>(){
                @Override public Wire allocate(){Wire w=new Wire(localhost,port);allocated.add(w);return w;}
                @Override public void bind(String expected,Wire w)throws IOException{
                    if(!NETWORK.equals(expected))throw new IOException("unexpected selected route");
                    w.wire.bind(new InetSocketAddress(localhost,0));w.bound=true;
                }
            },workers::add,owner::add);
            Probe receipt=new Probe();
            var a=dial.select(NETWORK,ROUTE,true);
            observed(lease,a.ticket());
            need(dial.start(a,PEER,port,()->true,receipt),"selected lease refused");
            workers.remove().run();
            Wire first=allocated.remove();
            try(Socket oldPeer=server.accept()){
                oldPeer.setSoTimeout(3000);
                need(first.wire.isConnected()&&receipt.successes==0&&owner.size()==1,
                    "actual TCP established without owner confirmation");
                lease.lost(a.ticket(),NETWORK);
                need(first.wire.isClosed()&&first.closes==1&&oldPeer.getInputStream().read()==-1,
                    "retiring exact lease did not close real TCP or send EOF");
                var b=dial.select(NETWORK,ROUTE,true);
                observed(lease,b.ticket());
                need(dial.start(b,PEER,port,()->true,receipt),"new exact lease not admitted");
                workers.remove().run();
                Wire next=allocated.remove();
                try(Socket newPeer=server.accept()){
                    newPeer.setSoTimeout(3000);
                    lease.lost(a.ticket(),NETWORK);
                    drain(owner);
                    need(receipt.successes==1&&receipt.failures==0&&receipt.accepted==next
                        &&!next.wire.isClosed()&&first.closes==1,"old queued callback crossed into replacement");
                    newPeer.getOutputStream().write(0x53);newPeer.getOutputStream().flush();
                    need(next.wire.getInputStream().read()==0x53,"new peer payload not delivered");
                    next.wire.getOutputStream().write(0xa7);next.wire.getOutputStream().flush();
                    need(newPeer.getInputStream().read()==0xa7,"replacement return data not delivered");
                    lease.retire(b.ticket());
                    need(next.closes==1&&newPeer.getInputStream().read()==-1,"replacement did not close only on own retirement");
                }
            }
            System.out.println("LINK_USB_BOUND_LOOPBACK_HANDOFF_OK controls="+checks);
        }
    }
}
