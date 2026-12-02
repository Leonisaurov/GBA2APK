package android.net;

import java.util.Arrays;
import java.util.List;

public final class LinkProperties {
    private final String name;
    private final List<LinkAddress> addresses;
    public LinkProperties(String name, LinkAddress... addresses) {
        this.name = name;
        this.addresses = Arrays.asList(addresses);
    }
    public String getInterfaceName() { return name; }
    public List<LinkAddress> getLinkAddresses() { return addresses; }
    public List<RouteInfo> getRoutes() { throw new AssertionError("discovery must not inspect peer routes"); }
}
