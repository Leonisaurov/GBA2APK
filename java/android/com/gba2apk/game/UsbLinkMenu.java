package com.gba2apk.game;

import android.app.AlertDialog;
import android.content.Context;
import android.content.DialogInterface;
import android.net.ConnectivityManager;
import android.net.InetAddresses;
import android.text.InputType;
import android.widget.EditText;
import android.widget.LinearLayout;
import java.io.Closeable;
import java.io.IOException;
import java.net.Inet6Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.util.Arrays;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/** The selected USB Network is never substituted with Android's default network. */
final class UsbLinkMenu {
    private static final int DIAL_TIMEOUT_MS = 6000, ACCEPT_TIMEOUT_MS = 90000, APPROVAL_SECONDS = 30;
    private static final byte[] APPROVED = {85, 83, 66, 1}; // USB menu confirmation; never passed to SIO.
    private final MainActivity activity;
    private final ConnectivityManager manager;

    private UsbLinkMenu(MainActivity activity) {
        this.activity = activity;
        this.manager = (ConnectivityManager) activity.getSystemService(Context.CONNECTIVITY_SERVICE);
    }

    static void show(MainActivity activity) { new UsbLinkMenu(activity).showOptions(); }

    private void showOptions() {
        String[] choices = {"Anfitrión por USB", "Invitado por USB", "Diagnóstico USB"};
        new AlertDialog.Builder(activity).setTitle("Enlace por red USB")
                .setItems(choices, new DialogInterface.OnClickListener() {
                    @Override public void onClick(DialogInterface dialog, int index) {
                        if (index == 2) diagnostic(UsbIpLink.discover(manager));
                        else chooseAddress(index == 1);
                    }
                })
                .setNegativeButton("Cancelar", null).show();
    }

    private void diagnostic(UsbIpLink.Discovery discovery) {
        message("Diagnóstico USB", discovery.status.reason() + "\n\n"
                + "Direcciones USB disponibles: " + discovery.candidates.size()
                + ". Android debe haber creado una red USB. Un cable conectado o cargando no basta."
                + " No se intentará conectar por Wi-Fi.");
    }

    private void chooseAddress(final boolean guest) {
        final UsbIpLink.Discovery discovery = UsbIpLink.discover(manager);
        if (discovery.candidates.isEmpty()) { diagnostic(discovery); return; }
        String[] addresses = new String[discovery.candidates.size()];
        for (int i = 0; i < addresses.length; i++) {
            UsbIpLink.Candidate item = discovery.candidates.get(i);
            addresses[i] = item.local.getHostAddress() + " (red " + item.network + ")";
        }
        new AlertDialog.Builder(activity).setTitle("Selecciona la IP local USB")
                .setItems(addresses, new DialogInterface.OnClickListener() {
                    @Override public void onClick(DialogInterface dialog, int index) {
                        UsbIpLink.Candidate candidate = discovery.candidates.get(index);
                        if (guest) askPeer(candidate); else startHost(candidate);
                    }
                })
                .setNegativeButton("Cancelar", null).show();
    }

    private void askPeer(final UsbIpLink.Candidate candidate) {
        final EditText ip = new EditText(activity);
        ip.setSingleLine(true);
        ip.setHint("IP del anfitrión");
        ip.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        final EditText port = new EditText(activity);
        port.setSingleLine(true);
        port.setHint("Puerto mostrado por el anfitrión");
        port.setInputType(InputType.TYPE_CLASS_NUMBER);
        LinearLayout form = new LinearLayout(activity);
        form.setOrientation(LinearLayout.VERTICAL);
        int padding = (int) (24 * activity.getResources().getDisplayMetrics().density);
        form.setPadding(padding, 0, padding, 0);
        form.addView(ip);
        form.addView(port);
        final AlertDialog prompt = new AlertDialog.Builder(activity).setTitle("Dirección USB del anfitrión")
                .setView(form).setNegativeButton("Cancelar", null).setPositiveButton("Conectar", null).create();
        prompt.show();
        prompt.getButton(DialogInterface.BUTTON_POSITIVE).setOnClickListener(new android.view.View.OnClickListener() {
            @Override public void onClick(android.view.View view) {
                final InetAddress peer;
                final int number;
                try {
                    peer = numericPeer(ip.getText().toString().trim(), candidate.local);
                } catch (IllegalArgumentException | IOException invalid) {
                    ip.setError("Usa una IP numérica, sin nombre, puerto ni zona");
                    return;
                }
                try {
                    String input = port.getText().toString().trim();
                    if (!input.matches("[0-9]{1,5}")) throw new NumberFormatException();
                    number = Integer.parseInt(input);
                    if (number < 1 || number > 65535) throw new NumberFormatException();
                } catch (NumberFormatException invalid) {
                    port.setError("Usa un puerto de 1 a 65535");
                    return;
                }
                UsbIpDiagnostic.Status status = UsbIpLink.diagnose(manager, candidate.network, candidate.local, peer);
                if (status != UsbIpDiagnostic.Status.READY) {
                    ip.setError(status.reason());
                    return;
                }
                prompt.dismiss();
                startGuest(candidate, peer, number);
            }
        });
    }

    private static InetAddress numericPeer(String input, InetAddress local) throws IOException {
        if (input.indexOf('%') >= 0) throw new IllegalArgumentException("zona no permitida");
        return scopedPeer(InetAddresses.parseNumericAddress(input), local);
    }

    private static InetAddress scopedPeer(InetAddress address, InetAddress local) throws IOException {
        if (address instanceof Inet6Address && address.isLinkLocalAddress() && local instanceof Inet6Address
                && ((Inet6Address) address).getScopeId() == 0)
            return Inet6Address.getByAddress(null, address.getAddress(), ((Inet6Address) local).getScopeId());
        return address;
    }

    private void startGuest(final UsbIpLink.Candidate candidate, final InetAddress peer, final int port) {
        activity.beginLink(true, new MainActivity.LinkOpener() {
            @Override public LinkConnection open(LinkAttempt attempt) throws IOException {
                requireReady(candidate, peer);
                // Track the unconnected socket so pausing/cancelling interrupts even an in-flight dial.
                Socket socket = attempt.own(candidate.network.getSocketFactory().createSocket());
                socket.bind(new InetSocketAddress(candidate.local, 0));
                socket.connect(new InetSocketAddress(peer, port), DIAL_TIMEOUT_MS);
                socket.setTcpNoDelay(true);
                requireReady(candidate, peer);
                LanDiscoveryPolicy.ApprovalInput approval =
                        new LanDiscoveryPolicy.ApprovalInput(socket,(APPROVAL_SECONDS + 5) * 1000);
                LinkConnection link = LinkConnection.over(approval, socket.getOutputStream(), socket);
                try {
                    if (!Arrays.equals(APPROVED, link.receive()))
                        throw new IOException("El anfitrión no confirmó el enlace USB");
                } catch (SocketTimeoutException expired) {
                    throw new IOException("El anfitrión no confirmó a tiempo", expired);
                }
                approval.admit();
                return link;
            }
        });
    }

    private void startHost(final UsbIpLink.Candidate candidate) {
        activity.beginLink(false, new MainActivity.LinkOpener() {
            @Override public LinkConnection open(LinkAttempt attempt) throws IOException {
                HostResources owned = attempt.own(new HostResources(attempt,
                        UsbIpLink.listen(manager, candidate.network, candidate.local, 0)));
                try {
                    owned.listener.setSoTimeout(ACCEPT_TIMEOUT_MS);
                    owned.showWaiting(endpoint(candidate.local, owned.listener.getLocalPort()));
                    Socket socket = owned.accept();
                    InetAddress peer = scopedPeer(socket.getInetAddress(), candidate.local);
                    requireReady(candidate, peer);
                    socket.setTcpNoDelay(true);
                    if (!owned.approvePeer(peer))
                        throw new IOException("No se confirmó la conexión USB");
                    requireReady(candidate, peer);
                    LinkConnection link = LinkConnection.over(socket.getInputStream(), socket.getOutputStream(), owned);
                    link.send(APPROVED);
                    return link;
                } catch (SocketTimeoutException expired) {
                    throw new IOException("No llegó un invitado por USB", expired);
                } finally {
                    owned.dismissDialogs();
                }
            }
        });
    }

    private void requireReady(UsbIpLink.Candidate candidate, InetAddress peer) throws IOException {
        UsbIpDiagnostic.Status status = UsbIpLink.diagnose(manager, candidate.network, candidate.local, peer);
        if (status != UsbIpDiagnostic.Status.READY) throw new IOException(status.reason());
    }

    private static String endpoint(InetAddress address, int port) {
        String plain = address.getHostAddress();
        int zone = plain.indexOf('%');
        if (zone >= 0) plain = plain.substring(0, zone); // Scope identifiers are specific to each handset.
        return address instanceof Inet6Address ? "[" + plain + "]:" + port : plain + ":" + port;
    }

    private void message(String title, String body) {
        new AlertDialog.Builder(activity).setTitle(title).setMessage(body).setPositiveButton("Cerrar", null).show();
    }

    /** Before handoff, an attempt owns both listening and accepted sockets. */
    private final class HostResources implements Closeable {
        private final LinkAttempt attempt;
        private final ServerSocket listener;
        private final CountDownLatch decision = new CountDownLatch(1);
        private volatile boolean allow, closed, uiFinished;
        private Socket accepted;
        private AlertDialog dialog; // accessed on UI thread only

        HostResources(LinkAttempt attempt, ServerSocket listener) {
            this.attempt = attempt;
            this.listener = listener;
        }

        Socket accept() throws IOException {
            Socket incoming = listener.accept();
            synchronized (this) {
                if (!closed) {
                    accepted = incoming;
                    incoming = null;
                }
            }
            if (incoming != null) {
                incoming.close();
                throw new IOException("Conexión cancelada");
            }
            listener.close(); // One incoming peer at a time; no longer listen during confirmation.
            return accepted;
        }

        void showWaiting(final String address) {
            activity.runOnUiThread(new Runnable() {
                @Override public void run() {
                    if (!mayShow()) return;
                    dialog = new AlertDialog.Builder(activity).setTitle("Esperando invitado USB")
                            .setMessage("Comparte esta IP y puerto con la otra persona:\n" + address
                                    + "\nIntroduce la IP y el puerto por separado en el invitado.")
                            .setNegativeButton("Cancelar", stop()).create();
                    dialog.setOnCancelListener(cancel());
                    dialog.show();
                }
            });
        }

        boolean approvePeer(final InetAddress address) throws IOException {
            activity.runOnUiThread(new Runnable() {
                @Override public void run() {
                    dismiss();
                    if (!mayShow()) { decision.countDown(); return; }
                    dialog = new AlertDialog.Builder(activity).setTitle("¿Aceptar al invitado USB?")
                            .setMessage("Solicitud desde " + address.getHostAddress()
                                    + ". Confirma que corresponde al otro equipo; la IP no autentica a la persona.")
                            .setPositiveButton("Aceptar", new DialogInterface.OnClickListener() {
                                @Override public void onClick(DialogInterface ignored, int which) {
                                    if (mayShow()) allow = true;
                                    decision.countDown();
                                }
                            })
                            .setNegativeButton("Rechazar", stop()).create();
                    dialog.setOnCancelListener(cancel());
                    dialog.show();
                }
            });
            try {
                return decision.await(APPROVAL_SECONDS, TimeUnit.SECONDS) && allow && !attempt.isCancelled();
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
                throw new IOException("Confirmación interrumpida", interrupted);
            }
        }

        private boolean mayShow() {
            return !closed && !uiFinished && !attempt.isCancelled() && !activity.isFinishing() && !activity.isDestroyed();
        }

        private DialogInterface.OnClickListener stop() {
            return new DialogInterface.OnClickListener() {
                @Override public void onClick(DialogInterface ignored, int which) { cancelAttempt(); }
            };
        }

        private DialogInterface.OnCancelListener cancel() {
            return new DialogInterface.OnCancelListener() {
                @Override public void onCancel(DialogInterface ignored) { cancelAttempt(); }
            };
        }

        private void cancelAttempt() {
            if (!attempt.isCancelled() && !uiFinished) activity.stopLink();
            decision.countDown();
        }

        private void dismiss() {
            if (dialog != null) { dialog.dismiss(); dialog = null; }
        }

        void dismissDialogs() {
            uiFinished = true;
            activity.runOnUiThread(new Runnable() { @Override public void run() { dismiss(); } });
        }

        @Override public void close() throws IOException {
            Socket socket;
            synchronized (this) {
                if (closed) return;
                closed = true;
                socket = accepted;
            }
            decision.countDown();
            dismissDialogs();
            IOException failure = null;
            try { listener.close(); } catch (IOException e) { failure = e; }
            if (socket != null) try { socket.close(); } catch (IOException e) {
                if (failure == null) failure = e; else failure.addSuppressed(e);
            }
            if (failure != null) throw failure;
        }
    }
}
