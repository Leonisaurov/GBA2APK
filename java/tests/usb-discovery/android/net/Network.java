package android.net;

import javax.net.SocketFactory;

public final class Network {
    public SocketFactory getSocketFactory() { throw new AssertionError("discovery must never open a socket"); }
}
