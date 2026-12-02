package android.net;

import android.os.Build;
import java.util.Arrays;

public final class NetworkCapabilities {
    public static final int TRANSPORT_CELLULAR = 0, TRANSPORT_WIFI = 1, TRANSPORT_BLUETOOTH = 2,
            TRANSPORT_ETHERNET = 3, TRANSPORT_VPN = 4, TRANSPORT_WIFI_AWARE = 5,
            TRANSPORT_USB = 8, TRANSPORT_THREAD = 9, TRANSPORT_SATELLITE = 10;
    private final int[] transports;
    public NetworkCapabilities(int... transports) { this.transports = transports; }
    public boolean hasTransport(int transport) {
        if ((transport == TRANSPORT_USB && Build.VERSION.SDK_INT < 31)
                || (transport == TRANSPORT_THREAD && Build.VERSION.SDK_INT < 34)
                || (transport == TRANSPORT_SATELLITE && Build.VERSION.SDK_INT < 35))
            throw new AssertionError("unguarded API fixture: transport " + transport);
        return Arrays.stream(transports).anyMatch(value -> value == transport);
    }
}
