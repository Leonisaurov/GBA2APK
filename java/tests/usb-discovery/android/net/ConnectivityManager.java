package android.net;

import java.util.LinkedHashMap;
import java.util.Map;

/** A controllable snapshot, not a model of Android network visibility. */
public final class ConnectivityManager {
    public boolean denyEnumeration;
    public final Map<Network, NetworkCapabilities> capabilities = new LinkedHashMap<>();
    public final Map<Network, LinkProperties> links = new LinkedHashMap<>();
    public Network denyProperties;

    public Network[] getAllNetworks() {
        if (denyEnumeration) throw new SecurityException("fixture");
        return capabilities.keySet().toArray(new Network[0]);
    }
    public NetworkCapabilities getNetworkCapabilities(Network network) { return capabilities.get(network); }
    public LinkProperties getLinkProperties(Network network) {
        if (denyProperties == network) throw new SecurityException("fixture");
        return links.get(network);
    }
}
