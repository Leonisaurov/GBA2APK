#!/usr/bin/env python3
"""Add low-cardinality logs to the disposable copy, never the production source."""
from pathlib import Path
import sys


def step(name):
    return f'LinkPresenceProbeActivity.trace("{name}");'


def instrument_panel(source):
    text=source.read_text()
    type_gate=next((t for t in ("TYPE.equalsIgnoreCase(s.getServiceType())","DirectLanRequest.isOwnServiceType(s.getServiceType())")
                    if "!"+t+ "){failed();return;}" in text),None)
    if type_gate is None:raise SystemExit("Unsupported candidate NSD type gate")
    pairs=(
        ('if(!supported()||nsd==null||!stillLocal.getAsBoolean()){failed();return;}',
         'if(!supported()){'+step("PLATFORM_UNSUPPORTED")+'failed();return;}'
         'if(nsd==null){'+step("NSD_UNAVAILABLE")+'failed();return;}'
         'if(!stillLocal.getAsBoolean()){'+step("WIFI_CHANGED_BEFORE_SHOW")+'failed();return;}'),
        ('start(false,null,null);',step("SEARCH_PANEL_ENTERED")+'start(false,null,null);'),
        ('mount(next);\n        if(!presence.consent', 'mount(next);if(!available){'+step("SEARCH_DIALOG_SHOWN")+
         '}\n        if(!presence.consent'),
        ('lock=wifi.createMulticastLock("MakerLanPresence");lock.setReferenceCounted(false);lock.acquire();',
         step("MULTICAST_LOCK_BEGIN")+
         'lock=wifi.createMulticastLock("MakerLanPresence");lock.setReferenceCounted(false);lock.acquire();'
         +step("MULTICAST_LOCK_ACQUIRED")),
        ('}catch(RuntimeException e){failed();return;}\n        until=',
         '}catch(RuntimeException e){'
         'LinkPresenceProbeActivity.trace(e instanceof SecurityException ? "START_SECURITY" :'
         'e instanceof IllegalArgumentException ? "START_ARGUMENT" :'
         'e instanceof IllegalStateException ? "START_STATE" : "START_RUNTIME_OTHER");failed();return;}\n        until='),
        ('if(!stillLocal.getAsBoolean()||SystemClock.elapsedRealtime()>=until){stop();return;}',
         'if(!stillLocal.getAsBoolean()){'+step("WIFI_CHANGED_DURING_LEASE")+'stop();return;}'
         'if(SystemClock.elapsedRealtime()>=until){'+step("PRESENCE_EXPIRED")+'stop();return;}'),
        ('nsd.discoverServices(TYPE,NsdManager.PROTOCOL_DNS_SD,network,handler::post,discovery);',
         step("NSD_DISCOVERY_CALL")+'nsd.discoverServices(TYPE,NsdManager.PROTOCOL_DNS_SD,network,handler::post,discovery);'
         +step("NSD_DISCOVERY_SUBMITTED")),
        ('onDiscoveryStarted(String type){discovering=true;',
         'onDiscoveryStarted(String type){'+step("NSD_DISCOVERY_ACTIVE")+'discovering=true;'),
        ('onStartDiscoveryFailed(String type,int error){if(live())failed();}',
         'onStartDiscoveryFailed(String type,int error){'
         'LinkPresenceProbeActivity.trace(error==NsdManager.FAILURE_INTERNAL_ERROR?"NSD_DISCOVERY_INTERNAL_ERROR":'
         'error==NsdManager.FAILURE_ALREADY_ACTIVE?"NSD_DISCOVERY_ALREADY_ACTIVE":'
         'error==NsdManager.FAILURE_MAX_LIMIT?"NSD_DISCOVERY_MAX_LIMIT":"NSD_DISCOVERY_OTHER_CODE");'
         'if(live())failed();}'),
        ('void failed(){\n        stop();Toast.makeText', 'void failed(){\n        '+step("PRESENCE_FAILED")+'stop();Toast.makeText'),
    )
    found_old=("onServiceFound(NsdServiceInfo s){\n"
               "                        if(!live()||!network.equals(s.getNetwork())||!DirectLanRequest.isOwnServiceType(s.getServiceType()))return;\n"
               "                        String name=s.getServiceName();\n"
               "                        if(name==null||name.length()<38||!name.startsWith(\"p1-\")||name.charAt(35)!='-')return;")
    found_new=("onServiceFound(NsdServiceInfo s){"+step("NSD_FOUND_CALLBACK")+
               "if(!live()){"+step("FOUND_STALE_LEASE")+"return;}"
               "if(!network.equals(s.getNetwork())){"
               'LinkPresenceProbeActivity.trace(s.getNetwork()==null?"FOUND_NO_NETWORK":"FOUND_WRONG_NETWORK");return;}'
               'String kind=s.getServiceType();'
               'LinkPresenceProbeActivity.trace(TYPE.equals(kind)?"FOUND_TYPE_CANONICAL":'
               '("." + TYPE.substring(0,TYPE.length()-1)).equals(kind)?"FOUND_TYPE_LEGACY":'
               'TYPE.substring(0,TYPE.length()-1).equals(kind)?"FOUND_TYPE_NO_TRAILING_DOT":"FOUND_TYPE_OTHER");'
               'if(!DirectLanRequest.isOwnServiceType(kind)){'+step("FOUND_TYPE_REFUSED")+'return;}'
               'String name=s.getServiceName();'
               'if(name==null||name.length()<38||!name.startsWith("p1-")||name.charAt(35)!=\'-\'){'
               +step("FOUND_NAME_REFUSED")+"return;}")
    replace(source,pairs+(
        (found_old,found_new),
        ('if(presence.select(id)!=null)services.put(id,new EndPoint(s));',
         'if(presence.select(id)!=null){services.put(id,new EndPoint(s));'+step("FOUND_ROW_ADMITTED")+
         '}else{'+step("FOUND_LEDGER_REFUSED")+'}'),
        ('for(LanPresence.Row row:rows){lease.displayed.add(row.id);adapter.add(row.alias);}',
         'for(LanPresence.Row row:rows){lease.displayed.add(row.id);adapter.add(row.alias);}'
         'if(!rows.isEmpty()){'+step("FOUND_LIST_RENDERED")+'}'),
        ('private void send(Lease current,String id){','private void send(Lease current,String id){'+step("SEND_CLICK")),
        ('if(!stillLocal.getAsBoolean()||lease!=current||endpoint==null||row==null){failed();return;}',
         'if(!stillLocal.getAsBoolean()){'+step("SEND_WIFI_CHANGED")+'failed();return;}'
         'if(lease!=current){'+step("SEND_STALE_LEASE")+'failed();return;}'
         'if(endpoint==null||row==null){'+step("SEND_SERVICE_GONE")+'failed();return;}'),
        ('nsd.resolveService(endpoint.service,handler::post,new NsdManager.ResolveListener(){',
         step("NSD_RESOLVE_BEGIN")+'nsd.resolveService(endpoint.service,handler::post,new NsdManager.ResolveListener(){'),
        ('onResolveFailed(NsdServiceInfo s,int error){if(ticket==attempt)failed();}',
         'onResolveFailed(NsdServiceInfo s,int error){if(ticket==attempt){'
         'LinkPresenceProbeActivity.trace(error==NsdManager.FAILURE_INTERNAL_ERROR?"NSD_RESOLVE_INTERNAL_ERROR":'
         'error==NsdManager.FAILURE_ALREADY_ACTIVE?"NSD_RESOLVE_ALREADY_ACTIVE":'
         'error==NsdManager.FAILURE_MAX_LIMIT?"NSD_RESOLVE_MAX_LIMIT":"NSD_RESOLVE_OTHER_CODE");failed();}}'),
        ('if(ticket!=attempt)return;\n                    if(!stillLocal.getAsBoolean()||!network.equals(s.getNetwork())||\n'
         '                        !endpoint.service.getServiceName().equals(s.getServiceName())||\n'
         '                        !'+type_gate+'){failed();return;}',
         'if(ticket!=attempt){'+step("RESOLVE_STALE")+'return;}'+step("NSD_RESOLVED")+
         'if(!stillLocal.getAsBoolean()){'+step("RESOLVED_WIFI_CHANGED")+'failed();return;}'
         'if(!network.equals(s.getNetwork())){'
         'LinkPresenceProbeActivity.trace(s.getNetwork()==null?"RESOLVED_NO_NETWORK":"RESOLVED_WRONG_NETWORK");failed();return;}'
         'if(!endpoint.service.getServiceName().equals(s.getServiceName())){'+step("RESOLVED_WRONG_NAME")+'failed();return;}'
         'LinkPresenceProbeActivity.trace('
         'TYPE.equals(s.getServiceType()) ? "RESOLVED_TYPE_CANONICAL" : '
         '("." + TYPE.substring(0,TYPE.length()-1)).equals(s.getServiceType()) ? '
         '"RESOLVED_TYPE_LEGACY" : TYPE.substring(0,TYPE.length()-1).equals(s.getServiceType()) ? '
         '"RESOLVED_TYPE_NO_TRAILING_DOT" : "RESOLVED_WRONG_TYPE");if(!'+type_gate+'){'
         +step("RESOLVED_TYPE_DENIED")+'failed();return;}'),
        ('if(!(target instanceof Inet4Address)||!target.isSiteLocalAddress()||target.equals(address)||!subnet.test(target)){failed();return;}',
         'if(!(target instanceof Inet4Address)||!target.isSiteLocalAddress()||target.equals(address)||!subnet.test(target)){'
         +step("RESOLVED_ADDRESS_REFUSED")+'failed();return;}'
         'LinkPresenceProbeActivity.trace(s.getPort()<1||s.getPort()>65535?"RESOLVED_PORT_REFUSED":"RESOLVED_ENDPOINT_ADMITTED");'),
        ('handler.postDelayed(()->{if(ticket==attempt&&outgoing==null)failed();},4000);',
         'handler.postDelayed(()->{if(ticket==attempt&&outgoing==null){'+step("NSD_RESOLVE_DEADLINE")+'failed();}},4000);'),
        ('}catch(RuntimeException failure){failed();}', '}catch(RuntimeException failure){'+step("NSD_RESOLVE_CALL_FAILED")+'failed();}'),
        ('}catch(java.io.IOException|RuntimeException failure){handler.post(()->{if(ticket==attempt)failed();});}',
         '}catch(java.io.IOException|RuntimeException failure){'
         'LinkPresenceProbeActivity.trace(failure instanceof java.net.SocketTimeoutException?"KNOCK_TIMEOUT":'
         'failure instanceof java.net.ConnectException?"KNOCK_CONNECT_ERROR":'
         'failure instanceof java.io.EOFException?"KNOCK_EOF":'
         'failure instanceof java.io.IOException?"KNOCK_IO_OTHER":"KNOCK_RUNTIME");'
         'handler.post(()->{if(ticket==attempt)failed();});}'),
        ('private boolean receive(Lease receiver) throws InterruptedException {',
         'private boolean receive(Lease receiver) throws InterruptedException {'+step("HOST_CONSENT_TELEGRAM")),
        ('if(!receiver.live()||!stillLocal.getAsBoolean()||answer.getCount()==0){answer.countDown();return;}',
         'if(!receiver.live()||!stillLocal.getAsBoolean()||answer.getCount()==0){'
         +step("HOST_CONSENT_NO_LONGER_LIVE")+'answer.countDown();return;}'),
        ('            ask.show();','            ask.show();'+step("HOST_APPROVAL_DIALOG_SHOWN")),
        ('if(answer.getCount()!=0&&dialog==ask&&stillLocal.getAsBoolean())allow.set(accept);',
         'if(answer.getCount()!=0&&dialog==ask&&stillLocal.getAsBoolean()){'
         'LinkPresenceProbeActivity.trace(accept?"HOST_APPROVE_CLICK":"HOST_REJECT_CLICK");allow.set(accept);}'),
        ('info.setServiceType(TYPE); info.setServiceName(', step("HOST_KNOCK_LISTENING")+'info.setServiceType(TYPE); info.setServiceName('),
        ('handler.post(()->{registered=true;if(!live())stopRegistration();});',
         'handler.post(()->{'+step("HOST_NSD_REGISTERED")+'registered=true;if(!live())stopRegistration();});'),
    ))


def instrument_request(source):
    replace(source,(
        ('try{s=server.accept();}','try{s=server.accept();'+step("HOST_TCP_CONNECTED")+'}'),
        ('if(closed||!local.test(s.getInetAddress())){quiet(s);continue;}',
         'if(closed||!local.test(s.getInetAddress())){'+step("HOST_SOURCE_REFUSED")+'quiet(s);continue;}'),
        ('byte[] frame=readExact(s,4+2*NONCE,MS);',
         'byte[] frame=readExact(s,4+2*NONCE,MS);'+step("HOST_FRAME_READ")),
        ('if(wire.getInt()!=VERSION)return;','if(wire.getInt()!=VERSION){'+step("HOST_FRAME_VERSION_REFUSED")+'return;}'),
        ('if(!MessageDigest.isEqual(expected,target)||!active())return;',
         'if(!MessageDigest.isEqual(expected,target)||!active()){'+step("HOST_FRAME_WINDOW_REFUSED")+'return;}'
         +step("HOST_FRAME_ADMITTED")),
        ('ownsPrompt=beginPrompt();','ownsPrompt=beginPrompt();if(!ownsPrompt){'+step("HOST_PROMPT_BUSY")+'}'),
        ('socket.connect(new InetSocketAddress(destination,port),MS);',
         step("GUEST_TCP_CONNECT")+'socket.connect(new InetSocketAddress(destination,port),MS);'+step("GUEST_TCP_CONNECTED")),
        ('out.writeInt(VERSION);out.write(target);out.write(serial);out.flush();',
         'out.writeInt(VERSION);out.write(target);out.write(serial);out.flush();'+step("GUEST_FRAME_SENT")),
        ('if(!MessageDigest.isEqual(serial,echoed))throw new IOException("Respuesta de otra solicitud");',
         'if(!MessageDigest.isEqual(serial,echoed)){'+step("GUEST_RESPONSE_NONCE_REFUSED")+
         'throw new IOException("Respuesta de otra solicitud");}'+step("GUEST_RESPONSE_NONCE_MATCH")),
    ))


def replace(source,pairs):
    text=source.read_text()
    for old,new in pairs:
        if text.count(old)!=1:raise SystemExit("Presence probe diagnostic anchor changed; review source")
        text=text.replace(old,new)
    source.write_text(text)


if __name__=="__main__":
    panel,request=map(Path,sys.argv[1:3])
    instrument_panel(panel)
    instrument_request(request)
    if sys.argv[3:]==["--player"]:
        replace(panel, (('void show(boolean available){',
             'void show(boolean available){LinkPresenceProbeActivity.trace(available?"ANNOUNCE_CLICK":"SEARCH_CLICK");'),))
        for source in (panel,request):
            text=source.read_text()
            old="LinkPresenceProbeActivity.trace("
            if old not in text:raise SystemExit("Missing expected disposable presence trace")
            source.write_text(text.replace(old,"LinkPresenceLabTrace.trace("))
    elif sys.argv[3:]:raise SystemExit("Unsupported disposable presence instrumentation mode")
