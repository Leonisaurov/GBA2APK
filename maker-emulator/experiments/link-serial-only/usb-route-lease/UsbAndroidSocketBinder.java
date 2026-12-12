package com.gitsnup.mgbaandroid;

import android.net.Network;
import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;

/** SDK35 adapter, not installed in Player; no alternate network or resolver. */
final class UsbAndroidSocketBinder implements UsbBoundConnect.Binder<Network,UsbAndroidSocketBinder.Wire> {
    static final class Wire implements UsbBoundConnect.Transport {
        final Socket socket=new Socket();
        @Override public void connect(int ip,int port,int timeout)throws IOException{
            byte[] bytes={(byte)(ip>>>24),(byte)(ip>>>16),(byte)(ip>>>8),(byte)ip};
            socket.connect(new InetSocketAddress(InetAddress.getByAddress(bytes),port),timeout);
        }
        @Override public void close()throws IOException{socket.close();}
    }
    @Override public Wire allocate(){return new Wire();}
    @Override public void bind(Network selected,Wire wire)throws IOException{selected.bindSocket(wire.socket);}
}
