#!/usr/bin/env python3
"""Add low-cardinality logs to the disposable copy, never the production source."""
from pathlib import Path
import sys


def step(name):
    return f'LinkPresenceProbeActivity.trace("{name}");'


def instrument(source):
    text=source.read_text()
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
    for old,new in pairs:
        if text.count(old)!=1:raise SystemExit("Presence probe diagnostic anchor changed; review source")
        text=text.replace(old,new)
    source.write_text(text)


if __name__=="__main__":instrument(Path(sys.argv[1]))
