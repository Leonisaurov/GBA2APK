package com.gba2apk.game;

import android.Manifest;
import android.bluetooth.*;
import android.content.Context;
import android.content.pm.PackageManager;
import android.os.Build;
import java.io.Closeable;
import java.io.IOException;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

/** Secure Android Classic Bluetooth RFCOMM; only already paired devices, no scan. */
public final class BluetoothLink {
    private static final UUID SERVICE = UUID.fromString("abe4dd34-ab64-4b7d-a575-2e73f287dad2");
    private BluetoothLink() {}

    public static boolean needsPermission(Context context) {
        return Build.VERSION.SDK_INT >= 31 && context.checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT)
            != PackageManager.PERMISSION_GRANTED;
    }

    enum State { NO_RADIO, PERMISSION, DISABLED, NO_PAIRED_DEVICES, READY }
    static State state(Context context) {
        if(!context.getPackageManager().hasSystemFeature(PackageManager.FEATURE_BLUETOOTH))return State.NO_RADIO;
        BluetoothManager manager=context.getSystemService(BluetoothManager.class);
        BluetoothAdapter adapter=manager==null?null:manager.getAdapter();
        if(adapter==null)return State.NO_RADIO;
        if(needsPermission(context))return State.PERMISSION;
        if(!adapter.isEnabled())return State.DISABLED;
        return adapter.getBondedDevices().isEmpty()?State.NO_PAIRED_DEVICES:State.READY;
    }
    static Set<BluetoothDevice> paired(Context context)throws IOException{
        return adapter(context).getBondedDevices();
    }
    private static BluetoothAdapter adapter(Context context) throws IOException {
        if(!context.getPackageManager().hasSystemFeature(PackageManager.FEATURE_BLUETOOTH))
            throw new IOException("Este equipo no ofrece Bluetooth clásico");
        if (needsPermission(context)) throw new IOException("Permiso de dispositivos cercanos no concedido");
        BluetoothManager manager = context.getSystemService(BluetoothManager.class);
        BluetoothAdapter adapter = manager == null ? null : manager.getAdapter();
        if (adapter == null || !adapter.isEnabled()) throw new IOException("Bluetooth clásico no disponible o desactivado");
        return adapter;
    }

    public static Listener listen(Context context) throws IOException {
        return new Listener(adapter(context).listenUsingRfcommWithServiceRecord("GBA2APK Link", SERVICE));
    }

    /** Prepare on caller; run connect on I/O worker. Closing the dial cancels a pending connect. */
    public static Dial dial(Context context, String pairedAddress) throws IOException {
        BluetoothDevice device = adapter(context).getRemoteDevice(Objects.requireNonNull(pairedAddress));
        if (device.getBondState() != BluetoothDevice.BOND_BONDED)
            throw new IOException("Empareja ambos dispositivos en Ajustes primero");
        return new Dial(device.createRfcommSocketToServiceRecord(SERVICE));
    }

    private static LinkConnection wrap(BluetoothSocket socket) throws IOException {
        return LinkConnection.over(socket.getInputStream(), socket.getOutputStream(), socket);
    }

    private static void closeFailed(Closeable owner, Throwable failure) {
        try { owner.close(); } catch (IOException close) { failure.addSuppressed(close); }
    }

    public static final class Dial implements Closeable {
        private final BluetoothSocket socket;
        private Dial(BluetoothSocket socket) { this.socket = socket; }
        public LinkConnection connect() throws IOException {
            try {
                socket.connect();
                return wrap(socket);
            } catch (IOException | RuntimeException failure) {
                closeFailed(socket, failure);
                throw failure;
            }
        }
        @Override public void close() throws IOException { socket.close(); }
    }

    public static final class Listener implements Closeable {
        private final BluetoothServerSocket server;
        private Listener(BluetoothServerSocket server) { this.server = server; }
        public LinkConnection accept() throws IOException {return accept(null,0);}
        LinkConnection accept(String peer,int timeoutMs) throws IOException {
            BluetoothSocket socket = timeoutMs==0?server.accept():server.accept(timeoutMs);
            try {
                if(peer!=null&&!peer.equalsIgnoreCase(socket.getRemoteDevice().getAddress()))
                    throw new IOException("El dispositivo no coincide con el seleccionado");
                return wrap(socket);
            } catch (IOException | RuntimeException failure) {
                closeFailed(socket, failure);
                throw failure;
            }
        }
        @Override public void close() throws IOException { server.close(); }
    }
}
