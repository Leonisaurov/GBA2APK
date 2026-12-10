package com.gba2apk.game;

import java.net.Inet6Address;
import java.net.InetAddress;
import java.util.Collection;
import java.util.function.Predicate;

/** Pure policy for an explicitly selected USB IP link; no access to Android or sockets. */
public final class UsbIpDiagnostic {
    private UsbIpDiagnostic() {}

    public enum Status {
        READY("Red USB seleccionada; falta establecer la conexión"),
        UNSUPPORTED_ANDROID("El diagnóstico de red USB requiere Android 12 o posterior"),
        SERVICE_UNAVAILABLE("El servicio de conectividad no está disponible"),
        SELECTION_REQUIRED("Selecciona una red USB explícitamente"),
        PERMISSION_DENIED("La aplicación no tiene permiso para consultar la red"),
        NO_USB_NETWORK("Android no expone una red USB disponible"),
        NETWORK_UNAVAILABLE("La red seleccionada ya no está disponible para la aplicación"),
        VPN_NOT_ALLOWED("La red seleccionada es una VPN"),
        MIXED_TRANSPORT("Android no identifica la red como exclusivamente USB"),
        NOT_USB("Android no identifica la red seleccionada como USB"),
        ETHERNET_NOT_USB("Android identifica la red como Ethernet, no como USB"),
        NO_LOCAL_IP("La red USB no tiene una dirección local utilizable"),
        LOCAL_IP_REQUIRED("Selecciona una dirección local de la red USB"),
        LOCAL_IP_NOT_ASSIGNED("La dirección local no pertenece a la red USB seleccionada"),
        INVALID_PEER("Indica una dirección IP válida y distinta para el otro dispositivo"),
        IP_FAMILY_MISMATCH("Ambas direcciones deben usar la misma versión IP"),
        NO_DIRECT_ROUTE("No hay una ruta directa al otro dispositivo por esta red USB");

        private final String reason;
        Status(String reason) { this.reason = reason; }
        public String reason() { return reason; }
    }

    static boolean usable(InetAddress address) {
        return address != null && !address.isLoopbackAddress() && !address.isAnyLocalAddress()
                && !address.isMulticastAddress()
                && (!(address instanceof Inet6Address) || !address.isLinkLocalAddress()
                        || ((Inet6Address) address).getScopeId() != 0);
    }

    private static boolean sameUsableAddress(InetAddress a, InetAddress b) {
        return a.equals(b) && (!(a instanceof Inet6Address) || !a.isLinkLocalAddress()
                || ((Inet6Address) a).getScopeId() == ((Inet6Address) b).getScopeId());
    }

    /** Accumulate matching routes on the chosen interface; prefer specificity and fail on ambiguity. */
    static final class RouteChoice {
        private int longest = -1;
        private boolean direct;
        void matchingRoute(int prefix, boolean unicast, boolean viaGateway) {
            if (prefix < longest) return;
            boolean candidate = prefix > 0 && unicast && !viaGateway;
            direct = prefix > longest ? candidate : direct && candidate;
            longest = prefix;
        }
        boolean direct() { return direct; }
    }

    static Status check(int api, boolean service, boolean selected, boolean permission, boolean visible,
            boolean usb, boolean vpn, boolean ethernet, boolean mixed, Collection<InetAddress> addresses,
            InetAddress local, InetAddress peer, Predicate<InetAddress> hasDirectRoute) {
        if (api < 31) return Status.UNSUPPORTED_ANDROID;
        if (!service) return Status.SERVICE_UNAVAILABLE;
        if (!selected) return Status.SELECTION_REQUIRED;
        if (!permission) return Status.PERMISSION_DENIED;
        if (!visible) return Status.NETWORK_UNAVAILABLE;
        if (vpn) return Status.VPN_NOT_ALLOWED;
        if (!usb) return ethernet ? Status.ETHERNET_NOT_USB : Status.NOT_USB;
        if (mixed) return Status.MIXED_TRANSPORT;
        boolean anyUsable = false, assigned = false;
        for (InetAddress address : addresses) {
            if (!usable(address)) continue;
            anyUsable = true;
            if (sameUsableAddress(address, local)) assigned = true;
        }
        if (!anyUsable) return Status.NO_LOCAL_IP;
        if (local == null) return Status.LOCAL_IP_REQUIRED;
        if (!assigned) return Status.LOCAL_IP_NOT_ASSIGNED;
        if (peer == null) return Status.READY; // A listener need not know the peer yet.
        if (!usable(peer) || peer.equals(local)) return Status.INVALID_PEER;
        if (local.getAddress().length != peer.getAddress().length) return Status.IP_FAMILY_MISMATCH;
        if (local instanceof Inet6Address && (local.isLinkLocalAddress() || peer.isLinkLocalAddress())
                && ((Inet6Address) local).getScopeId() != ((Inet6Address) peer).getScopeId())
            return Status.NO_DIRECT_ROUTE;
        return hasDirectRoute.test(peer) ? Status.READY : Status.NO_DIRECT_ROUTE;
    }
}
