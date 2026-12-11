#!/usr/bin/env python3
"""Modify a disposable DirectActivity source copy, never the tracked app."""
import pathlib
import sys

target = pathlib.Path(sys.argv[1])
lab_copy = pathlib.Path(sys.argv[2]).resolve()
if lab_copy not in target.resolve().parents or not (lab_copy/".ephemeral-player-seam").is_file():
    raise SystemExit("Expected an explicitly staged isolated lab archive")
s = target.read_text()


def inject(anchor, replacement):
    global s
    if s.count(anchor) != 1:
        raise SystemExit("Review changed DirectActivity recovery seam: " + anchor.splitlines()[0])
    s = s.replace(anchor, replacement)


mark = "    private final DirectCableAttempt cableAttempt=new DirectCableAttempt();"
inject(mark, mark + '''
    // Disposable laboratory build only. No stock panel or network action calls this entry.
    private volatile PlayerRecoveryIngress labRecovery;
    private volatile long labActivityRevision,labConsentRevision;
    private long labCoreGeneration,labHoldSequence;
    private long labOwnerExecutionRevision;

    private PlayerRecoveryIngress.Scope labRecoveryScope(){
        boolean foreground=active&&!closed&&!isFinishing()&&!isDestroyed()&&coopOwner==null;
        return new PlayerRecoveryIngress.Scope(this,cable,core,labCoreGeneration,labActivityRevision,
                labConsentRevision,labConsentRevision,DirectCableAttempt.Transport.WIFI,foreground,
                mayUseLanLink(),checkSelfPermission(android.Manifest.permission.INTERNET)==
                  android.content.pm.PackageManager.PERMISSION_GRANTED&&
                  checkSelfPermission(android.Manifest.permission.ACCESS_NETWORK_STATE)==
                  android.content.pm.PackageManager.PERMISSION_GRANTED,labRecovery!=null);
    }

    // A future lab driver must provide the already sealed *paused* core and exact authenticated
    // successor. This does not derive a recovery grant from the existing fresh pairing callback.
    void labOfferSealedWifiRecovery(SafeRecoveryWindow seal,String expectedSession,String expectedPeer,
            int expectedRole,long expectedEpoch,long expectedBoundary,long expectedExecutionRevision,
            PlayerRecoveryIngress.Candidate candidate){
        if(seal==null||expectedSession==null||expectedPeer==null||candidate==null||candidate.channel==null){
            if(seal!=null)seal.cancel();
            if(candidate!=null&&candidate.channel!=null)candidate.channel.close();
            return;
        }
        if(!queue.post(()->{
            if(labRecovery!=null||!active||closed||core==0||cable.running()||cableAttempt.starting()||
                    coopOwner!=null||expectedExecutionRevision!=labOwnerExecutionRevision||
                    candidate.transport!=DirectCableAttempt.Transport.WIFI){
                seal.cancel();candidate.channel.close();return;
            }
            PlayerRecoveryIngress.Scope atHold=labRecoveryScope();
            PlayerRecoveryIngress.Scope bound=new PlayerRecoveryIngress.Scope(atHold.activity,atHold.owner,atHold.core,
                atHold.coreGeneration,atHold.lifecycle,atHold.capabilityRevision,atHold.permissionRevision,
                atHold.transport,atHold.foreground,atHold.capable,atHold.permitted,true);
            final long hold=++labHoldSequence;
            PlayerRecoveryIngress ingress=new PlayerRecoveryIngress(bound,seal,expectedSession,expectedPeer,
                expectedRole,expectedEpoch,expectedBoundary,cableAttempt,this::labRecoveryScope,
                SystemClock::elapsedRealtime,r->queue.post(()->{r.run();if(labHoldSequence==hold)labReleaseRecovery(false);}));
            labRecovery=ingress;
            PlayerRecoveryIngress.Prompt prompt=ingress.offer(candidate);
            if(prompt==null){labReleaseRecovery(true);return;}
            queue.postDelayed(()->{if(labRecovery==ingress)labReleaseRecovery(true);},5000L);
            runOnUiThread(()->{
                if(!active||closed||labRecovery!=ingress)return;
                new AlertDialog.Builder(this).setTitle("Reanudar Link (prueba)")
                    .setMessage("¿Confirmas reanudar la conexión Wi-Fi con el mismo jugador?")
                    .setNegativeButton("No",(d,w)->labRecoveryChoice(ingress,prompt,false))
                    .setPositiveButton("Reanudar",(d,w)->labRecoveryChoice(ingress,prompt,true))
                    .setOnCancelListener(d->labRecoveryChoice(ingress,prompt,false)).show();
            });
        })){seal.cancel();candidate.channel.close();}
    }
    private void labRecoveryChoice(PlayerRecoveryIngress ingress,PlayerRecoveryIngress.Prompt prompt,boolean allow){
        if(labRecovery!=ingress)return;
        if(!ingress.decide(prompt,allow))queue.post(()->{if(labRecovery==ingress)labReleaseRecovery(true);});
    }
    private void labReleaseRecovery(boolean cancel){
        PlayerRecoveryIngress ingress=labRecovery;
        if(ingress==null)return;
        if(cancel)ingress.cancel();
        labRecovery=null;
        queue.removeCallbacks(tick);
        if(core!=0&&active&&!closed){
            if(cable.running()){
                activeSpeed=FramePacer.NORMAL;
                clearActiveCheats();
            }
            pacer.reset(SystemClock.uptimeMillis(),activeSpeed);
            queue.post(tick);
        }
    }
    private void labRevokeRecovery(DirectCableAttempt.Transport only){
        if(only!=null&&only!=DirectCableAttempt.Transport.WIFI)return;
        PlayerRecoveryIngress ingress=labRecovery;
        if(ingress!=null){
            // Retire synchronously before a queued owner callback can attach.
            ingress.cancel();
            queue.post(()->{if(labRecovery==ingress)labReleaseRecovery(false);});
        }
    }
''')
# Keep the ordinary fresh-pair callback from racing the isolated hold.
inject("if(!active || closed || cableAttempt.starting() || cable.running() || coopOwner!=null){",
       "if(labRecovery!=null || !active || closed || cableAttempt.starting() || cable.running() || coopOwner!=null){")
inject("if(core==0 || !active || closed || coopOwner!=null || !cableAttempt.current(attempt)){",
       "if(labRecovery!=null || core==0 || !active || closed || coopOwner!=null || !cableAttempt.current(attempt)){")
inject("        if(cableAttempt.revoke(transport)", "        labRevokeRecovery(transport);\n        if(cableAttempt.revoke(transport)")
inject("return cableAttempt.starting() || cable.running()", "return labRecovery!=null || cableAttempt.starting() || cable.running()")
inject("            motion.ownerFrame(core);\n            final int keys=input.frame();",
       "            if(labRecovery!=null)return;\n            ++labOwnerExecutionRevision;\n            motion.ownerFrame(core);\n            final int keys=input.frame();")
inject('if(core==0)throw new IOException("native load");',
       'if(core==0)throw new IOException("native load");\n                ++labCoreGeneration;')
inject("    @Override public void onPause(){", "    @Override public void onPause(){\n        ++labActivityRevision;labRevokeRecovery(null);")
inject("    @Override public void onDestroy(){", "    @Override public void onDestroy(){\n        ++labActivityRevision;labRevokeRecovery(null);")
inject("        lanOptIn.setEnabled(false);", "        ++labConsentRevision;labRevokeRecovery(DirectCableAttempt.Transport.WIFI);\n        lanOptIn.setEnabled(false);")
inject("        super.onRequestPermissionsResult(code,names,grants);",
       "        ++labConsentRevision;labRevokeRecovery(null);\n        super.onRequestPermissionsResult(code,names,grants);")
target.write_text(s)
