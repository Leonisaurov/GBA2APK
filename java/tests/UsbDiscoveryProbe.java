package com.gba2apk.game;

import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.Build;
import java.net.InetAddress;
import static android.net.NetworkCapabilities.*;
import static com.gba2apk.game.UsbIpDiagnostic.Status.*;

public final class UsbDiscoveryProbe {
    private static final int USB = TRANSPORT_USB;
    private static int checks;

    private static void equal(Object wanted, Object got) {
        if (!wanted.equals(got)) throw new AssertionError(wanted + " != " + got);
    }

    private static UsbIpLink.Discovery expect(UsbIpDiagnostic.Status status, int count, ConnectivityManager cm) {
        UsbIpLink.Discovery d = UsbIpLink.discover(cm);
        equal(status, d.status);
        equal(count, d.candidates.size());
        checks++;
        return d;
    }

    private static Network put(ConnectivityManager cm, String name, int[] transports, int... octets)
            throws Exception {
        Network n = new Network();
        cm.capabilities.put(n, new NetworkCapabilities(transports));
        if (octets.length > 0) {
            LinkAddress[] addresses = new LinkAddress[octets.length];
            for (int i = 0; i < octets.length; i++) addresses[i] = new LinkAddress(
                    InetAddress.getByAddress(octets[i] == 0 ? new byte[4]
                            : new byte[] {(byte) 192, 0, 2, (byte) octets[i]}));
            cm.links.put(n, new LinkProperties(name, addresses));
        }
        return n;
    }

    public static void main(String[] args) throws Exception {
        Build.VERSION.SDK_INT = 30;
        ConnectivityManager denied = new ConnectivityManager();
        denied.denyEnumeration = true;
        expect(UNSUPPORTED_ANDROID, 0, denied);

        for (int api : new int[] {31, 34, 35}) {
            Build.VERSION.SDK_INT = api;
            expect(SERVICE_UNAVAILABLE, 0, null);
            expect(PERMISSION_DENIED, 0, denied);

            ConnectivityManager cm = new ConnectivityManager();
            expect(NO_USB_NETWORK, 0, cm); // empty visible snapshot (does not infer cable state)
            put(cm, "usb0", new int[] {TRANSPORT_ETHERNET}, 7);
            put(cm, "rndis0", new int[] {TRANSPORT_WIFI}, 8);
            for (int mix : new int[] {TRANSPORT_ETHERNET, TRANSPORT_VPN, TRANSPORT_WIFI,
                    TRANSPORT_CELLULAR, TRANSPORT_BLUETOOTH, TRANSPORT_WIFI_AWARE})
                put(cm, "usb1", new int[] {USB, mix}, 9);
            if (api >= 34) put(cm, "usb2", new int[] {USB, TRANSPORT_THREAD}, 10);
            if (api >= 35) put(cm, "usb3", new int[] {USB, TRANSPORT_SATELLITE}, 11);
            cm.capabilities.put(new Network(), null); // race: capability vanished
            expect(NO_USB_NETWORK, 0, cm);
            put(cm, "usb4", new int[] {USB});
            put(cm, "usb5", new int[] {USB}, 0);
            expect(NO_LOCAL_IP, 0, cm);

            Network onlyUsb = put(cm, "eth9", new int[] {USB}, 0, 12, 13);
            UsbIpLink.Discovery picked = expect(SELECTION_REQUIRED, 2, cm);
            for (int i = 0; i < picked.candidates.size(); i++) {
                UsbIpLink.Candidate candidate = picked.candidates.get(i);
                equal(onlyUsb, candidate.network);
                equal("192.0.2." + (12+i), candidate.local.getHostAddress());
            }
            try {
                picked.candidates.clear();
                throw new AssertionError("caller could mutate results");
            } catch (UnsupportedOperationException expected) { }
            cm.denyProperties = put(cm, "usb-denied", new int[] {USB}, 14);
            expect(PERMISSION_DENIED, 0, cm); // refuse even already-collected addresses
            cm.denyProperties = null;
            cm.capabilities.remove(onlyUsb);
            expect(SELECTION_REQUIRED, 1, cm); // no stale selection
        }
        System.out.println("PASS " + checks + " USB discovery decisions; Android 30/31/34/35 inputs, no sockets");
    }
}
