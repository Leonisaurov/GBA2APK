package com.gba2apk.game;

import java.net.Inet6Address;
import java.net.InetAddress;
import java.util.Arrays;
import java.util.Collection;
import java.util.Collections;
import static com.gba2apk.game.UsbIpDiagnostic.Status.*;

public final class UsbIpDiagnosticProbe {
    private static InetAddress ip(String value) throws Exception { return InetAddress.getByName(value); }

    private static void expect(UsbIpDiagnostic.Status wanted, UsbIpDiagnostic.Status got) {
        if (wanted != got) throw new AssertionError(wanted + " != " + got);
    }

    private static UsbIpDiagnostic.Status selected(Collection<InetAddress> assigned, InetAddress local,
            InetAddress peer, boolean direct) {
        return UsbIpDiagnostic.check(35, true, true, true, true, true, false, false, false, assigned, local, peer,
                address -> direct);
    }

    public static void main(String[] args) throws Exception {
        InetAddress usbIp = ip("192.0.2.10"), otherIp = ip("198.51.100.10"), peer = ip("192.0.2.11");
        Collection<InetAddress> assigned = Collections.singletonList(usbIp);
        expect(UNSUPPORTED_ANDROID, UsbIpDiagnostic.check(30, false, false, false, false, false, false, false,
                false, assigned, usbIp, peer, a -> true));
        expect(SERVICE_UNAVAILABLE, UsbIpDiagnostic.check(35, false, false, false, false, false, false, false,
                false, assigned, usbIp, peer, a -> true));
        expect(SELECTION_REQUIRED, UsbIpDiagnostic.check(35, true, false, true, true, true, false, false,
                false, assigned, usbIp, peer, a -> true));
        expect(PERMISSION_DENIED, UsbIpDiagnostic.check(35, true, true, false, true, true, false, false,
                false, assigned, usbIp, peer, a -> true));
        expect(NETWORK_UNAVAILABLE, UsbIpDiagnostic.check(35, true, true, true, false, true, false, false,
                false, assigned, usbIp, peer, a -> true));
        expect(VPN_NOT_ALLOWED, UsbIpDiagnostic.check(35, true, true, true, true, true, true, false,
                false, assigned, usbIp, peer, a -> true));
        expect(NOT_USB, UsbIpDiagnostic.check(35, true, true, true, true, false, false, false,
                false, assigned, usbIp, peer, a -> true));
        expect(ETHERNET_NOT_USB, UsbIpDiagnostic.check(35, true, true, true, true, false, false, true,
                false, assigned, usbIp, peer, a -> true));

        expect(MIXED_TRANSPORT, UsbIpDiagnostic.check(35, true, true, true, true, true, false, false, true,
                assigned, usbIp, peer, a -> true));
        expect(READY, selected(assigned, usbIp, peer, true)); // No default-network or upstream requirement.
        expect(READY, selected(assigned, usbIp, null, false)); // Listener.
        expect(NO_LOCAL_IP, selected(Arrays.asList(ip("0.0.0.0"), ip("127.0.0.1"), ip("fe80::23")), null, null, true));
        expect(LOCAL_IP_REQUIRED, selected(assigned, null, peer, true));
        expect(LOCAL_IP_NOT_ASSIGNED, selected(assigned, otherIp, peer, true));
        expect(INVALID_PEER, selected(assigned, usbIp, usbIp, true));
        expect(INVALID_PEER, selected(assigned, usbIp, ip("224.0.0.1"), true));
        expect(IP_FAMILY_MISMATCH, selected(assigned, usbIp, ip("2001:db8::1"), true));
        expect(NO_DIRECT_ROUTE, selected(assigned, usbIp, peer, false));

        Inet6Address localV6 = Inet6Address.getByAddress(null, ip("fe80::12").getAddress(), 2);
        Inet6Address peerV6 = Inet6Address.getByAddress(null, ip("fe80::13").getAddress(), 2);
        Inet6Address wrongScope = Inet6Address.getByAddress(null, peerV6.getAddress(), 3);
        expect(READY, selected(Collections.singletonList(localV6), localV6, peerV6, true));
        expect(NO_DIRECT_ROUTE, selected(Collections.singletonList(localV6), localV6, wrongScope, true));

        UsbIpDiagnostic.RouteChoice routes = new UsbIpDiagnostic.RouteChoice();
        routes.matchingRoute(0, true, false);
        if (routes.direct()) throw new AssertionError("default is not a direct peer route");
        routes.matchingRoute(24, true, false);
        if (!routes.direct()) throw new AssertionError("more specific direct route lost");
        routes.matchingRoute(16, true, true);
        if (!routes.direct()) throw new AssertionError("less specific gateway overrode direct");
        routes.matchingRoute(24, true, true);
        if (routes.direct()) throw new AssertionError("ambiguous next hop was accepted");
        routes.matchingRoute(32, false, false);
        if (routes.direct()) throw new AssertionError("unreachable host route was accepted");
        System.out.println("PASS USB IP platform policy, assigned addresses, direct route preference and fail-closed reasons");
    }
}
