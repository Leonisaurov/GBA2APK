package com.gitsnup.mgbaandroid;

import java.io.EOFException;
import java.net.ConnectException;
import java.net.SocketTimeoutException;
import java.security.InvalidKeyException;
import java.security.KeyStoreException;
import java.security.SignatureException;
import java.security.cert.CertificateException;
import java.security.cert.CertificateExpiredException;
import java.security.cert.CertificateNotYetValidException;
import java.util.Locale;
import javax.net.ssl.SSLException;
import javax.net.ssl.SSLHandshakeException;
import javax.net.ssl.SSLPeerUnverifiedException;

/** Fixed laboratory classification only. Never return exception text or secrets. */
final class LinkLabTlsTrace {
    private LinkLabTlsTrace() {}

    static String failure(boolean host, Throwable error) {
        String kind="OTHER";
        for (int i=0; i<12 && error!=null; i++,error=error.getCause()) {
            String reason=leaf(error);
            if (!reason.equals("OTHER")) kind=reason;
        }
        return (host?"HOST_FAILURE_":"GUEST_FAILURE_")+kind;
    }

    private static String leaf(Throwable error) {
        if (error instanceof CertificateExpiredException) return "CERT_EXPIRED";
        if (error instanceof CertificateNotYetValidException) return "CERT_NOT_YET_VALID";
        if (error instanceof CertificateException || error instanceof SSLPeerUnverifiedException) return "CERT";
        if (error instanceof InvalidKeyException || error instanceof KeyStoreException) return "KEY";
        if (error instanceof SignatureException) return "SIGNATURE";
        if (error instanceof SocketTimeoutException) return "TIMEOUT";
        if (error instanceof ConnectException) return "CONNECT";
        if (error instanceof EOFException) return "EOF";
        if (error instanceof SSLException) {
            // Only known provider reasons are mapped; never interpolate data.
            String m=error.getMessage();
            m=m==null?"":m.toLowerCase(Locale.ROOT);
            if (m.contains("no_certificate_set") || m.contains("no available authentication scheme"))
                return "NO_CERT";
            if (m.contains("no_private_key_assigned") || m.contains("private_key_operation_failed"))
                return "KEY";
            if (m.contains("no_common_signature_algorithms") || m.contains("no suitable signature algorithm") ||
                m.contains("no shared signature algorithms")) return "SIGNATURE_SCHEME";
            if (m.contains("certificate_verify_failed")) return "CERT";
            if (m.contains("unexpected eof")) return "EOF";
            if (m.contains("protocol_version") || m.contains("unsupported protocol")) return "PROTOCOL";
            return error instanceof SSLHandshakeException?"HANDSHAKE":"TLS";
        }
        return "OTHER";
    }
}
