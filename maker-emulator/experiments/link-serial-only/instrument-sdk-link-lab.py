#!/usr/bin/env python3
"""Inject allowlisted Android phase markers only into the disposable source archive."""
import argparse
from pathlib import Path

TAG = "MakerLinkLab"


def classified_failure():
    return f'android.util.Log.i("{TAG}",LinkLabTlsTrace.failure(invite==null,ex));'


def marker(name):
    return f'android.util.Log.i("{TAG}","{name}");'


def inject(path, pairs):
    s = path.read_text()
    for old, new in pairs:
        if s.count(old) != 1:
            raise SystemExit(f"{path.name}: ambiguous lab instrumentation; review the source anchor")
        s = s.replace(old, new)
    path.write_text(s)


KEY_DIGESTS=".setDigests(KeyProperties.DIGEST_SHA256,KeyProperties.DIGEST_SHA384,KeyProperties.DIGEST_SHA512)"
DUAL_KEY_DIGESTS=(".setDigests(KeyProperties.DIGEST_SHA256,KeyProperties.DIGEST_SHA384,"
                  "KeyProperties.DIGEST_SHA512,KeyProperties.DIGEST_NONE)"
                  "\n                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)")


def allow_probed_dual_key(keys):
    # Only a disposable Android role APK. Key purposes stay SIGN/VERIFY;
    # Conscrypt's private-key Cipher delegates the raw sign operation.
    inject(keys,((KEY_DIGESTS,DUAL_KEY_DIGESTS),))


def instrument(source,dual_key=False):
    activity = source/"DirectActivity.java"
    def canvas_state(flag,phase,bg,glyph):
        # Sample both uniform background and actual glyph foreground/hole;
        # green/red must be flat where the fixture removes the A prompt.
        middle="0xffffffff" if glyph else bg
        return (f"if(!{flag} && game.getPixel(9,0)=={bg} && game.getPixel(220,100)=={bg} && "
                f"game.getPixel(120,56)=={middle} && game.getPixel(120,64)=={bg}){{{flag}=true;"
                + marker(phase) + "}")
    blue="0xff0000ff"
    amber="0xffffff00"
    green="0xff00ff00"
    red="0xffff0000"
    inject(activity, (
        ("super.onCreate(state);","super.onCreate(state);" + marker("APP_READY")),
        ("private boolean canvasReported;",
         "private boolean canvasReported,labBlueRendered,labAmberRendered,labGreenRendered,labRedRendered;"),
        ("if(fresh)c.drawBitmap(game,null,gameRect,paint);",
         "if(fresh){c.drawBitmap(game,null,gameRect,paint);" +
         canvas_state("labBlueRendered","FIXTURE_BLUE_IN_CANVAS",blue,True) +
         canvas_state("labAmberRendered","FIXTURE_AMBER_IN_CANVAS",amber,True) +
         canvas_state("labGreenRendered","FIXTURE_GREEN_IN_CANVAS",green,False) +
         canvas_state("labRedRendered","FIXTURE_RED_IN_CANVAS",red,False) + "}"),
        ("super.onResume();","super.onResume();" + marker("APP_RESUMED")),
        ("if(core==0)throw new IOException(\"native load\");",
         "if(core==0)throw new IOException(\"native load\");" + marker("CORE_OPEN")),
        ("if(!reported){reported=true;Log.i(TAG,\"Decoded first mGBA frame \"+frame);}",
         "if(!reported){reported=true;Log.i(TAG,\"Decoded first mGBA frame \"+frame);" +
         marker("FIRST_CORE_FRAME") + "if(pixels[9]==0xff0000ff){" + marker("FIRST_CORE_BLUE") + "}}"),
        ("if(fresh && !canvasReported){canvasReported=true;drawn=true;",
         "if(fresh && !canvasReported){canvasReported=true;drawn=true;" + marker("FIRST_CANVAS_FRAME")),
        ("private void showSaveMenu(){","private void showSaveMenu(){" + marker("PLAYER_MENU_OPEN")),
    ))
    panel = source/"DirectLanPanel.java"
    tls = source/"DirectLanTls.java"
    inject(panel, (
        ("void showMenu(){","void showMenu(){" + marker("LINK_MENU_OPEN")),
        ("EditText code=new EditText(activity);",marker("JOIN_FORM_OPEN") + "EditText code=new EditText(activity);"),
        ("try{begin(local,DirectLanTls.parse(code.getText().toString()));}",
         "try{" + marker("SUBMIT") + "DirectLanTls.Invite invite=DirectLanTls.parse(code.getText().toString());"
         + marker("INVITE_PARSED") + "begin(local,invite);}"),
        ('catch(Exception ex){toast("Invitación local inválida");}',
         'catch(Exception ex){' + marker("INVITE_REJECTED") + 'toast("Invitación local inválida");}'),
        ("if(attempt!=null||channel!=null)return;",
         "if(attempt!=null||channel!=null){" + marker("ATTEMPT_BUSY") + "return;}" + marker("ATTEMPT_STARTED")),
        ("int role=invite==null?0:1;", "int role=invite==null?0:1;" + marker("WORKER_STARTED")),
        ("}catch(Exception ex){activity.runOnUiThread(()->{",
         "}catch(Exception ex){" + marker("WORKER_FAILED") + classified_failure() + "activity.runOnUiThread(()->{"),
        ("peer.paired(role,channel);", "peer.paired(role,channel);" + marker("APP_PAIRED")),
    ))
    keys = source/"DirectLanKeys.java"
    if dual_key:
        allow_probed_dual_key(keys)
    decision = ('android.util.Log.i("MakerLinkLab", "RSA".equals(t) ? "HOST_KEY_RSA" : "HOST_KEY_OTHER_TYPE");')
    inject(keys, (
        ('return "RSA".equals(t)?new String[]{alias}:null;',
         decision+'return "RSA".equals(t)?new String[]{alias}:null;'),
        ('chooseServerAlias(String t,Principal[] i,Socket socket){',
         'chooseServerAlias(String t,Principal[] i,Socket socket){'+decision),
        ('chooseEngineServerAlias(String t,Principal[] i,SSLEngine engine){',
         'chooseEngineServerAlias(String t,Principal[] i,SSLEngine engine){'+decision),
        ('getCertificateChain(String a){return alias.equals(a)?new X509Certificate[]{cert}:null;}',
         'getCertificateChain(String a){if(alias.equals(a)){'+marker("HOST_CERT_SELECTED")+
         '}return alias.equals(a)?new X509Certificate[]{cert}:null;}'),
        ('getPrivateKey(String a){return alias.equals(a)?key:null;}',
         'getPrivateKey(String a){if(alias.equals(a)){'+marker("HOST_PRIVATE_KEY_SELECTED")+
         '}return alias.equals(a)?key:null;}'),
    ))
    inject(tls, (
        ("server.bind(new InetSocketAddress(addr,0),1);",
         "server.bind(new InetSocketAddress(addr,0),1);" + marker("HOST_BOUND")),
        ("socket=(SSLSocket)server.accept();","socket=(SSLSocket)server.accept();"+marker("HOST_TCP_ACCEPTED")),
        ("if(!local(socket.getInetAddress(),testLoopback))throw new IOException(\"Invitación solo local\");",
         "if(!local(socket.getInetAddress(),testLoopback)){"+marker("HOST_REMOTE_NOT_LOCAL")+
         "throw new IOException(\"Invitación solo local\");}"+marker("HOST_REMOTE_LOCAL")),
        ("socket.startHandshake();\n                DataInputStream",
         marker("HOST_TLS_BEGIN")+"socket.startHandshake();"+marker("HOST_TLS_VERIFIED")+
         "\n                DataInputStream"),
        ("if(!valid)throw new IOException(\"Invitación equivocada\");",
         "if(!valid){"+marker("HOST_TOKEN_REJECTED")+"throw new IOException(\"Invitación equivocada\");}"+
         marker("HOST_TOKEN_ACCEPTED")),
        ("checkServerTrusted(X509Certificate[] c,String type) throws CertificateException{",
         "checkServerTrusted(X509Certificate[] c,String type) throws CertificateException{"+
         marker("GUEST_TRUST_CHECK")),
        ("if(!MessageDigest.isEqual(actual,expected))throw new CertificateException(\"El anfitrión no coincide\");",
         "if(!MessageDigest.isEqual(actual,expected)){"+marker("GUEST_PIN_MISMATCH")+
         "throw new CertificateException(\"El anfitrión no coincide\");}"+marker("GUEST_PIN_VERIFIED")),
        ("Socket tcp=localNetwork.createSocket();", marker("NETWORK_SOCKET_BEGIN") +
         "Socket tcp=localNetwork.createSocket();" + marker("NETWORK_SOCKET_READY")),
        ("tcp.connect(new InetSocketAddress(invite.addr,invite.port),CONNECT_MS);",
         marker("TCP_CONNECT_BEGIN") + "tcp.connect(new InetSocketAddress(invite.addr,invite.port),CONNECT_MS);" +
         marker("TCP_CONNECTED")),
        ("socket.setSoTimeout(CONNECT_MS);socket.setTcpNoDelay(true);socket.startHandshake();",
         "socket.setSoTimeout(CONNECT_MS);socket.setTcpNoDelay(true);" + marker("TLS_BEGIN") +
         "socket.startHandshake();" + marker("TLS_VERIFIED")),
        ("out.write(HELLO);out.write(invite.token);out.flush();",
         "out.write(HELLO);out.write(invite.token);out.flush();" + marker("TOKEN_SENT")),
        ("socket.setSoTimeout(0);ok=true;return socket;",
         "socket.setSoTimeout(0);ok=true;" + marker("HOST_APPROVED") + "return socket;"),
    ))


if __name__ == "__main__":
    p=argparse.ArgumentParser()
    p.add_argument("source",type=Path)
    p.add_argument("--dual-probed-key",action="store_true")
    a=p.parse_args()
    instrument(a.source,a.dual_probed_key)
