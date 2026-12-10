package android.net;

import java.net.InetAddress;

public final class RouteInfo {
    public static final int RTN_UNICAST = 1;
    public String getInterface() { throw new AssertionError(); }
    public boolean matches(InetAddress address) { throw new AssertionError(); }
    public IpPrefix getDestination() { throw new AssertionError(); }
    public int getType() { throw new AssertionError(); }
    public boolean hasGateway() { throw new AssertionError(); }

    public static final class IpPrefix {
        public int getPrefixLength() { throw new AssertionError(); }
    }
}
