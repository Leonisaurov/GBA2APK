package com.gba2apk.game;

import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.Build;
import java.io.IOException;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;

/**
 * TCP plumbing for an already configured Android USB IP network.
 * Does not establish USB tethering, send the GBA serial protocol, or select a default network.
 * Call on a worker thread. Callers own and close the returned sockets.
 */
public final class UsbIpLink {
    private UsbIpLink() {}

    /** Requires Android 12+ and an app-visible USB Network. */
    public static Socket connect(ConnectivityManager manager, Network network, InetAddress local,
            InetAddress peer, int port, int timeoutMs) throws IOException {
        requireLocalAddress(manager, network, local);
        return WiredLinkSockets.connect(network.getSocketFactory(), local, peer, port, timeoutMs);
    }

    /** Listens only on a verified address of the selected USB network, never all interfaces. */
    public static ServerSocket listen(ConnectivityManager manager, Network network,
            InetAddress local, int port) throws IOException {
        requireLocalAddress(manager, network, local);
        return WiredLinkSockets.listen(local, port);
    }

    private static void requireLocalAddress(ConnectivityManager manager, Network network, InetAddress local)
            throws IOException {
        if (Build.VERSION.SDK_INT < 31)
            throw new IOException("Android does not expose USB network selection on this version");
        if (manager == null || network == null || local == null || local.isLoopbackAddress())
            throw new IOException("a USB network and an assigned local address are required");
        NetworkCapabilities capabilities = manager.getNetworkCapabilities(network);
        if (capabilities == null || !capabilities.hasTransport(NetworkCapabilities.TRANSPORT_USB)
                || capabilities.hasTransport(NetworkCapabilities.TRANSPORT_VPN))
            throw new IOException("selected network is not an available USB network");
        LinkProperties properties = manager.getLinkProperties(network);
        if (properties != null) for (LinkAddress address : properties.getLinkAddresses())
            if (address.getAddress().equals(local)) return;
        throw new IOException("address is not assigned to selected USB network");
    }
}
