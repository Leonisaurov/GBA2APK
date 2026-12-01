package com.gba2apk.game;

import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.RouteInfo;
import android.os.Build;
import java.io.IOException;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * TCP plumbing for an already configured Android USB IP network.
 * Does not establish USB tethering, send the GBA serial protocol, or select a default network.
 * Call socket creation on a worker thread. Callers own and close the returned sockets.
 */
public final class UsbIpLink {
    private UsbIpLink() {}

    public static final class Candidate {
        public final Network network;
        public final InetAddress local;
        private Candidate(Network network, InetAddress local) { this.network = network; this.local = local; }
    }

    public static final class Discovery {
        public final UsbIpDiagnostic.Status status;
        public final List<Candidate> candidates;
        private Discovery(UsbIpDiagnostic.Status status, List<Candidate> candidates) {
            this.status = status;
            this.candidates = Collections.unmodifiableList(candidates);
        }
    }

    public static List<Candidate> candidates(ConnectivityManager manager) {
        return discover(manager).candidates;
    }

    /** Discovers explicitly selectable addresses, never starts an IP connection or tethering. */
    @SuppressWarnings("deprecation")
    public static Discovery discover(ConnectivityManager manager) {
        if (Build.VERSION.SDK_INT < 31) return unavailable(UsbIpDiagnostic.Status.UNSUPPORTED_ANDROID);
        if (manager == null) return unavailable(UsbIpDiagnostic.Status.SERVICE_UNAVAILABLE);
        List<Candidate> result = new ArrayList<>();
        boolean sawUsb = false;
        try {
            for (Network network : manager.getAllNetworks()) {
                NetworkCapabilities c = manager.getNetworkCapabilities(network);
                if (c == null || !c.hasTransport(NetworkCapabilities.TRANSPORT_USB)
                        || mixedWithUsb(c)) continue;
                sawUsb = true;
                for (InetAddress address : addresses(manager.getLinkProperties(network)))
                    if (UsbIpDiagnostic.usable(address)) result.add(new Candidate(network, address));
            }
        } catch (SecurityException denied) {
            return unavailable(UsbIpDiagnostic.Status.PERMISSION_DENIED);
        }
        if (result.isEmpty()) return unavailable(sawUsb ? UsbIpDiagnostic.Status.NO_LOCAL_IP
                : UsbIpDiagnostic.Status.NO_USB_NETWORK);
        return new Discovery(UsbIpDiagnostic.Status.SELECTION_REQUIRED, result);
    }

    private static Discovery unavailable(UsbIpDiagnostic.Status status) {
        return new Discovery(status, Collections.emptyList());
    }

    /** A null peer validates a listener; a specified one must have a direct USB route. */
    public static UsbIpDiagnostic.Status diagnose(ConnectivityManager manager, Network network,
            InetAddress local, InetAddress peer) {
        int api = Build.VERSION.SDK_INT;
        if (api < 31) return UsbIpDiagnostic.Status.UNSUPPORTED_ANDROID;
        if (manager == null) return UsbIpDiagnostic.Status.SERVICE_UNAVAILABLE;
        if (network == null) return UsbIpDiagnostic.Status.SELECTION_REQUIRED;
        try {
            NetworkCapabilities c = manager.getNetworkCapabilities(network);
            LinkProperties p = c == null ? null : manager.getLinkProperties(network);
            return UsbIpDiagnostic.check(api, true, true, true, c != null && p != null,
                    has(c, NetworkCapabilities.TRANSPORT_USB), has(c, NetworkCapabilities.TRANSPORT_VPN),
                    has(c, NetworkCapabilities.TRANSPORT_ETHERNET), mixedWithUsb(c),
                    addresses(p), local, peer,
                    new java.util.function.Predicate<InetAddress>(){
                        @Override public boolean test(InetAddress address){ return hasDirectRoute(p,address); }
                    });
        } catch (SecurityException denied) {
            return UsbIpDiagnostic.Status.PERMISSION_DENIED;
        }
    }

    public static Socket connect(ConnectivityManager manager, Network network, InetAddress local,
            InetAddress peer, int port, int timeoutMs) throws IOException {
        if (peer == null) throw new IOException(UsbIpDiagnostic.Status.INVALID_PEER.reason());
        requireReady(diagnose(manager, network, local, peer));
        return WiredLinkSockets.connect(network.getSocketFactory(), local, peer, port, timeoutMs);
    }

    /** Listens only on a verified address of the selected USB network, never all interfaces. */
    public static ServerSocket listen(ConnectivityManager manager, Network network,
            InetAddress local, int port) throws IOException {
        requireReady(diagnose(manager, network, local, null));
        return WiredLinkSockets.listen(local, port);
    }

    private static void requireReady(UsbIpDiagnostic.Status status) throws IOException {
        if (status != UsbIpDiagnostic.Status.READY) throw new IOException(status.reason());
    }

    private static boolean has(NetworkCapabilities c, int type) { return c != null && c.hasTransport(type); }

    private static boolean mixedWithUsb(NetworkCapabilities c) {
        return has(c, NetworkCapabilities.TRANSPORT_WIFI)
                || has(c, NetworkCapabilities.TRANSPORT_CELLULAR)
                || has(c, NetworkCapabilities.TRANSPORT_BLUETOOTH)
                || has(c, NetworkCapabilities.TRANSPORT_ETHERNET)
                || has(c, NetworkCapabilities.TRANSPORT_VPN)
                || has(c, NetworkCapabilities.TRANSPORT_WIFI_AWARE)
                || (Build.VERSION.SDK_INT >= 34 && has(c, NetworkCapabilities.TRANSPORT_THREAD))
                || (Build.VERSION.SDK_INT >= 35 && has(c, NetworkCapabilities.TRANSPORT_SATELLITE));
    }

    private static List<InetAddress> addresses(LinkProperties properties) {
        if (properties == null) return Collections.emptyList();
        List<InetAddress> result = new ArrayList<>();
        for (LinkAddress address : properties.getLinkAddresses()) result.add(address.getAddress());
        return result;
    }

    private static boolean hasDirectRoute(LinkProperties properties, InetAddress address) {
        if (properties == null || properties.getInterfaceName() == null) return false;
        UsbIpDiagnostic.RouteChoice choice = new UsbIpDiagnostic.RouteChoice();
        for (RouteInfo route : properties.getRoutes()) {
            if (!properties.getInterfaceName().equals(route.getInterface()) || !route.matches(address)) continue;
            choice.matchingRoute(route.getDestination().getPrefixLength(), route.getType() == RouteInfo.RTN_UNICAST,
                    route.hasGateway());
        }
        return choice.direct();
    }
}
