#!/usr/bin/env python3
"""Inject allowlisted Android phase markers only into the disposable source archive."""
from pathlib import Path
import sys

TAG = "MakerLinkLab"


def marker(name):
    return f'android.util.Log.i("{TAG}","{name}");'


def inject(path, pairs):
    s = path.read_text()
    for old, new in pairs:
        if s.count(old) != 1:
            raise SystemExit(f"{path.name}: ambiguous lab instrumentation; review the source anchor")
        s = s.replace(old, new)
    path.write_text(s)


def instrument(source):
    activity = source/"DirectActivity.java"
    def canvas_state(flag,phase,bg,glyph):
        # Sample both uniform background and actual glyph foreground/hole;
        # green/red must be flat where the fixture removes the A prompt.
        middle="0xffffffff" if glyph else bg
        return (f"if(!{flag} && game.getPixel(9,0)=={bg} && game.getPixel(220,100)=={bg} && "
                f"game.getPixel(120,56)=={middle} && game.getPixel(120,64)=={bg}){{{flag}=true;"
                + marker(phase) + "}}")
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
         "}catch(Exception ex){" + marker("WORKER_FAILED") + "activity.runOnUiThread(()->{"),
        ("peer.paired(role,channel);", "peer.paired(role,channel);" + marker("APP_PAIRED")),
    ))
    inject(tls, (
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
    instrument(Path(sys.argv[1]))
