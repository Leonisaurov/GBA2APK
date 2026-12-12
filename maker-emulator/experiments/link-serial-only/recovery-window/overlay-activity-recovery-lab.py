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
    private AlertDialog labDecisionDialog;
    private PlayerRecoveryIngress labDialogOwner;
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
                labDialogOwner=ingress;
                labDecisionDialog=new AlertDialog.Builder(this).setTitle("Reanudar Link (prueba)")
                    .setMessage("¿Confirmas reanudar la conexión Wi-Fi con el mismo jugador?")
                    .setNegativeButton("No",(d,w)->labRecoveryChoice(ingress,prompt,false))
                    .setPositiveButton("Reanudar",(d,w)->labRecoveryChoice(ingress,prompt,true))
                    .setOnCancelListener(d->labRecoveryChoice(ingress,prompt,false)).show();
            });
        })){seal.cancel();candidate.channel.close();}
    }
    private void labDismissChoice(PlayerRecoveryIngress ingress){
        runOnUiThread(()->{
            if(labDialogOwner!=ingress)return;
            AlertDialog dialog=labDecisionDialog;
            labDialogOwner=null;labDecisionDialog=null;
            if(dialog!=null)dialog.dismiss();
        });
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
        labDismissChoice(ingress);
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
            labDismissChoice(ingress);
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
if len(sys.argv)==4 and sys.argv[3]=="--lifecycle-probe":
    inject(mark, mark + r'''
    // Synthetic consent fixture reachable from the disposable instrumenter only.
    boolean labProbeReady(){return active&&fresh&&!closed;}
    boolean labProbeForeground(){return active&&!closed;}
    boolean labProbeHeld(){return labRecovery!=null;}
    boolean labProbeCableStarted(){return cable.running()||cableAttempt.starting();}
    AlertDialog labProbeDialog(){return labDecisionDialog;}
    DirectLanPanel labProbeRealLanPanel(){
        lanOptIn.setEnabled(true);
        showExperimentalLink();
        return lanPanel;
    }
    void labProbeDisableWifi(){disableLanLink();}
    long labProbeSoloFrames(){return labProbeSoloFrames;}
    long labProbeCableFrames(){return labProbeCableFrames;}
    long labProbeCableStarts(){return labProbeCableStarts;}
    private volatile long labProbeSoloFrames,labProbeCableFrames,labProbeCableStarts;
    void labProbeOpenWifi(DirectLinkOwner.Channel channel){
        startAuthenticatedLink(0,channel,DirectCableAttempt.Transport.WIFI);
    }
    boolean labProbeReserveReplacement(DirectLinkOwner.Channel old,DirectLinkOwner.Channel next){
        if(!labProbeReady()||labProbeCableStarted()||labProbeHeld())return false;
        startAuthenticatedLink(0,old,DirectCableAttempt.Transport.WIFI);
        if(!cableAttempt.starting())return false;
        stopLanLink();
        startAuthenticatedLink(0,next,DirectCableAttempt.Transport.BLUETOOTH);
        return cableAttempt.starting();
    }
    boolean labProbePostToOwner(Runnable r){return queue!=null&&queue.post(r);}
    boolean labProbeOwnsCable(){return cable.running();}
    void labProbeRetireActiveWifi(){stopLanLink();}
    void labProbeRetireActiveBluetooth(){stopLink(DirectCableAttempt.Transport.BLUETOOTH);}

    void labProbeStage(DirectLinkOwner.Channel channel){
        if(!labProbeReady()){channel.close();return;}
        lanOptIn.setEnabled(true); // in-memory opt-in, not a peer choice or saved production setting
        if(!queue.post(()->{
            if(labRecovery!=null||cable.running()||core==0||!active||closed){channel.close();return;}
            queue.removeCallbacks(tick);
            String session="synthetic-lifecycle",peer="synthetic-peer";
            SafeRecoveryWindow seal=SafeRecoveryWindow.open(2,5,SystemClock.elapsedRealtime(),5000,
                                                        session,peer,true,false,false,false);
            PlayerRecoveryIngress.Candidate candidate=new PlayerRecoveryIngress.Candidate(session,peer,3,5,
                DirectCableAttempt.Transport.WIFI,0,true,true,channel);
            labOfferSealedWifiRecovery(seal,session,peer,0,3,5,labOwnerExecutionRevision,candidate);
        }))channel.close();
    }
''')
    inject("                clearActiveCheats();\n                queue.removeCallbacks(tick);",
           "                ++labProbeCableStarts;\n                clearActiveCheats();\n                queue.removeCallbacks(tick);")
    inject("            if(frame==DirectLinkOwner.SOLO)frame=nativeFrame(core,keys,pixels);",
           "            if(frame==DirectLinkOwner.SOLO){frame=nativeFrame(core,keys,pixels);if(frame>=0)++labProbeSoloFrames;}\n"
           "            else if(frame>=0&&cable.running())++labProbeCableFrames;")
    # Use the actual preparing dialog construction but bypass socket creation.
    # The boolean sentinel retains the exact old listener as a discriminating control.
    panel=target.with_name("DirectLanPanel.java")
    panel_source=panel.read_text()
    before='''        show(new AlertDialog.Builder(activity).setTitle("Preparando Link local")
            .setMessage("Mantén esta aplicación abierta.").setNegativeButton("Cancelar",(d,w)->stop())
            .setOnCancelListener(d->stop()).create());'''
    if panel_source.count(before)!=1:
        raise SystemExit("Review changed production LAN pending dialog")
    helper='''
    private void showPreparing(Attempt p,boolean guarded){
        show(new AlertDialog.Builder(activity).setTitle("Preparando Link local")
            .setMessage("Mantén esta aplicación abierta.")
            .setNegativeButton("Cancelar",(d,w)->labCancelPreparing(d,p,guarded))
            .setOnCancelListener(d->labCancelPreparing(d,p,guarded)).create());
    }
    private void labCancelPreparing(android.content.DialogInterface d,Attempt p,boolean guarded){
        if(!guarded || dialog==d && attempt==p)stop();
    }
    AlertDialog labStagePending(boolean guarded){
        if(!permitted.getAsBoolean()||attempt!=null||channel!=null)
            throw new IllegalStateException("Invalid synthetic LAN dialog setup");
        Attempt p=new Attempt();
        attempt=p;
        showPreparing(p,guarded);
        return dialog;
    }
    boolean labPending(AlertDialog expected){
        return attempt!=null&&!attempt.cancelled&&dialog==expected&&expected.isShowing();
    }
'''
    begin="    private void begin(Local local,DirectLanTls.Invite invite){"
    if panel_source.count(begin)!=1:
        raise SystemExit("Review changed production LAN pairing entry")
    panel.write_text(panel_source.replace(before,"        showPreparing(p,true);").replace(begin,helper+begin))
target.write_text(s)
