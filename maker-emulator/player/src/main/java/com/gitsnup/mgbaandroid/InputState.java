package com.gitsnup.mgbaandroid;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;

/** Merges independent sources; native consumes GBA active-high key mask once per frame. */
public final class InputState {
    public static final int A=1,B=2,SELECT=4,START=8,RIGHT=16,LEFT=32,UP=64,DOWN=128,R=256,L=512,ALL=1023;
    private static final int H=RIGHT|LEFT,V=UP|DOWN,ALL_AXES=0x3f;
    private final Map<Integer,Integer> touch=new HashMap<>();
    private final Map<Long,Integer> key=new HashMap<>();
    private final Map<Long,Long> heldHidGesture=new HashMap<>(),heldFallbackGesture=new HashMap<>();
    // Replayed initial DOWN must not start an already completed press again.
    private final Map<Long,Long> completedKeyGesture=new LinkedHashMap<>();
    // Bounded retirement history survives UI focus clears. Android reuses device IDs.
    private final Map<Integer,Long> retiredHidBefore=new LinkedHashMap<>();
    private final Map<Integer,Integer> retiredMotionChannels=new HashMap<>();
    private final Map<Integer,Integer> axis=new HashMap<>(),hat=new HashMap<>();
    private final Map<Integer,Integer> physicalTriggers=new HashMap<>(), mappedTriggers=new HashMap<>();
    private final Map<Integer,Integer> heldLeftMapping=new HashMap<>(),heldRightMapping=new HashMap<>();
    // A latched edge survives a short release, but only its source should
    // be retired by a controller disconnect or an Android touch cancel.
    private final Map<Integer,Integer> pendingDevices=new HashMap<>(), pendingMotion=new HashMap<>();
    // Provisional owned key edges can be revoked until their exact gesture is released or exposed to a frame.
    private final Map<Long,Integer> pendingKeyActive=new HashMap<>(),pendingKeyReleased=new HashMap<>();
    private static final class HidPulse {
        int bits;
        long time;
        HidPulse(int bits,long time){this.bits=bits;this.time=time;}
    }
    private final Map<Long,HidPulse> pendingHidReleased=new HashMap<>();
    private final Map<Integer,Long> canceledMotionAt=new HashMap<>();
    private final Map<Integer,long[]> lastMotionTimes=new HashMap<>();
    private int held,pendingTouch;
    // Android batches samples stamped before a dialog, remap or pause into future delivery.
    private long hidWindowSince=-1;
    private static int normalize(int k){
        if((k&H)==H) k&=~H;
        if((k&V)==V) k&=~V;
        return k&ALL;
    }
    private void changed(){
        int touchBits=0;
        for(int k:touch.values())touchBits|=k;
        int next=touchBits;
        for(int k:key.values())next|=k;
        for(int k:axis.values())next|=k;
        for(int k:hat.values())next|=k;
        for(int k:mappedTriggers.values())next|=k;
        int conflicted=((next&H)==H?H:0)|((next&V)==V?V:0);
        if(conflicted!=0){
            pendingTouch&=~conflicted;
            clearPendingDirections(pendingDevices,conflicted);
            clearPendingDirections(pendingMotion,conflicted);
            clearPendingDirections(pendingKeyActive,conflicted);
            clearPendingDirections(pendingKeyReleased,conflicted);
            for(HidPulse pulse:pendingHidReleased.values())pulse.bits&=~conflicted;
            pendingHidReleased.values().removeIf(pulse->pulse.bits==0);
        }
        next=normalize(next);
        int edges=next&~held;
        if(edges!=0){
            pendingTouch|=edges&touchBits;
            for(Map.Entry<Long,Integer> entry:key.entrySet()){
                long identity=entry.getKey();
                if(heldHidGesture.containsKey(identity)||heldFallbackGesture.containsKey(identity))latch(pendingKeyActive,identity,edges&entry.getValue());
                else latch(pendingDevices,(int)(identity>>32),edges&entry.getValue());
            }
            for(Map.Entry<Integer,Integer> entry:axis.entrySet())latch(pendingMotion,entry.getKey(),edges&entry.getValue());
            for(Map.Entry<Integer,Integer> entry:hat.entrySet())latch(pendingMotion,entry.getKey(),edges&entry.getValue());
            for(Map.Entry<Integer,Integer> entry:mappedTriggers.entrySet())latch(pendingMotion,entry.getKey(),edges&entry.getValue());
        }
        held=next;
    }
    private static <K> void clearPendingDirections(Map<K,Integer> pending,int directions){
        pending.replaceAll((device,bits)->bits&~directions);
        pending.values().removeIf(bits->bits==0);
    }
    private static <K> void latch(Map<K,Integer> pending,K device,int bits){
        if(bits!=0)pending.merge(device,bits,(a,b)->a|b);
    }
    private static <K> void set(Map<K,Integer> m,K id,int k){
        k&=ALL;
        if(k==0)m.remove(id);else m.put(id,k);
    }
    private void latchOverlappingTouch(int id,int bits){
        // A short touch belongs to its pointer even when hardware already
        // holds that virtual button. Leave gamepad direction arbitration alone.
        pendingTouch|=bits&held&~(H|V)&~touch.getOrDefault(id,0);
    }
    public synchronized void touch(int id,int k){
        latchOverlappingTouch(id,k);
        set(touch,id,k);changed();
    }
    /** Replace all touch positions atomically (Android batches pointer changes). */
    public synchronized void touches(Map<Integer,Integer> points) {
        for(Map.Entry<Integer,Integer> entry:points.entrySet())latchOverlappingTouch(entry.getKey(),entry.getValue());
        touch.clear();
        for(Map.Entry<Integer,Integer> entry:points.entrySet())set(touch,entry.getKey(),entry.getValue());
        changed();
    }
    private static long keyIdentity(int device,int code){return ((long)device<<32)|(code&0xffffffffL);}
    public synchronized void key(int device,int code,int k) {
        set(key,keyIdentity(device,code),k);changed();
    }

    /** A queued key without Android HID metadata still belongs to its original input epoch. */
    synchronized boolean fallbackKey(int device,int code,long downTime,int bit){
        return fallbackKey(device,code,downTime,bit,0,false);
    }
    synchronized boolean fallbackKey(int device,int code,long downTime,int bit,int repeats){
        return fallbackKey(device,code,downTime,bit,repeats,false);
    }
    synchronized boolean fallbackKey(int device,int code,long downTime,int bit,int repeats,boolean canceled){
        if(downTime<=hidWindowSince)return false;
        Long retired=retiredHidBefore.get(device);
        if(retired!=null&&downTime<retired)return false;
        long identity=keyIdentity(device,code);
        Long live=heldFallbackGesture.get(identity);
        if(bit==0||canceled){
            if(live==null){
                if(!heldHidGesture.containsKey(identity))rememberCompletedGesture(identity,downTime);
                return false;
            }
            if(downTime!=live)return false;
            finishKeyEdge(identity,canceled);
            heldFallbackGesture.remove(identity);
            bit=0;
            rememberCompletedGesture(identity,downTime);
        }else{
            Long completed=completedKeyGesture.get(identity);
            if(repeats!=0||(live!=null&&downTime<=live)||(completed!=null&&downTime<=completed))return false;
            pendingKeyActive.remove(identity);
            // A source-less pad tap still belongs to this gesture, not the
            // other pad that already held the virtual button.
            latch(pendingKeyActive,identity,bit&held&~(H|V));
            heldFallbackGesture.put(identity,downTime);
        }
        key(device,code,bit);
        return true;
    }

    // Resolve UP from its accepted DOWN, not the current device/source.
    // A pad may become classifiable as HID after a fallback DOWN was accepted.
    synchronized boolean consumeOwnedRelease(int device,int code,long downTime,boolean canceled){
        if(consumeHeldHidRelease(device,code,downTime,canceled))return true;
        if(!heldFallbackGesture.containsKey(keyIdentity(device,code)))return false;
        fallbackKey(device,code,downTime,0,0,canceled);
        // Even an older foreign UP must not fall through to another mapping.
        return true;
    }

    // Once a DOWN was accepted as HID, its release belongs to that
    // gesture even when Android no longer supplies its device descriptor
    // or reports a source that would otherwise enter the keyboard path.
    synchronized boolean consumeHeldHidRelease(int device,int code,long downTime,boolean canceled){
        if(!heldHidGesture.containsKey(keyIdentity(device,code)))return false;
        hidKey(device,code,downTime,false,0,canceled,0);
        // Also consume an older release instead of falling back to key().
        return true;
    }

    // A fallback repeat must not replace a held physical gesture's mapping.
    // A new initial DOWN for the same key proves the old UP was lost.
    synchronized boolean consumeHeldHidFallbackDown(int device,int code,long downTime,int repeats,boolean canceled){
        Long owned=heldHidGesture.get(keyIdentity(device,code));
        if(owned==null)return false;
        if(canceled)hidKey(device,code,downTime,true,0,true,0);
        else if(repeats==0&&downTime>owned){
            if(hidKey(device,code,owned,false,0,true,0))return false;
        }
        return true;
    }

    boolean hidKey(int device,int code,long downTime,boolean down,int repeat,boolean canceled,int bit){
        return hidKey(device,code,downTime,down,repeat,canceled,bit,true);
    }
    /** A retired release/repeat cannot act on a fresh gamepad press with the same Android handle. */
    synchronized boolean hidKey(int device,int code,long downTime,boolean down,int repeat,boolean canceled,
                                int bit,boolean enabledDevice){
        if(downTime<=hidWindowSince)return false;
        long identity=keyIdentity(device,code);
        Long live=heldHidGesture.get(identity);
        if(down&&!canceled){
            if(!enabledDevice)return false; // Exact owned releases above this source check still retire normally.
            Long retired=retiredHidBefore.get(device);
            if(retired!=null&&downTime<retired)return false;
            Long completed=completedKeyGesture.get(identity);
            if(completed!=null&&downTime<=completed)return false;
            Long fallback=heldFallbackGesture.get(identity);
            if(repeat!=0||bit==0||(live!=null&&downTime<=live)||(fallback!=null&&downTime<=fallback))return false;
            heldFallbackGesture.remove(identity);
            // The aggregate bit may already be held by another source. Keep
            // this short button press owned by its pad in case the first
            // source is removed before the next frame. Direction arbitration
            // is still purely aggregate so a former direction cannot cancel
            // a new opposite direction.
            // A fresh zero-repeat DOWN replaces any incomplete gesture
            // for this physical key (e.g. its UP was lost). Its button
            // remains a new provisional edge even if its predecessor was
            // still holding the same mapping.
            pendingKeyActive.remove(identity);
            latch(pendingKeyActive,identity,bit&held&~(H|V));
            heldHidGesture.put(identity,downTime);
            set(key,identity,bit);
        }else{
            if(live==null){
                Long retired=retiredHidBefore.get(device);
                // A release observed before its DOWN still ends that gesture.
                // Fence only an unowned, current-handle gesture; an orphan
                // cannot change held bits or clear the other input lane.
                if(enabledDevice&&(retired==null||downTime>=retired)
                        &&!heldFallbackGesture.containsKey(identity))
                    rememberCompletedGesture(identity,downTime);
                return false;
            }
            if(downTime!=live)return false;
            finishHidEdge(device,identity,downTime,canceled);
            heldHidGesture.remove(identity);
            rememberCompletedGesture(identity,downTime);
            set(key,identity,0);
        }
        changed();
        return true;
    }
    private void finishKeyEdge(long identity,boolean canceled){
        Integer edge=pendingKeyActive.remove(identity);
        if(edge!=null&&!canceled)latch(pendingKeyReleased,identity,edge);
    }
    private void finishHidEdge(int device,long identity,long downTime,boolean canceled){
        Integer edge=pendingKeyActive.remove(identity);
        if(edge==null||canceled)return;
        int pulse=edge,opposing=opposite(0,pulse,H)|opposite(0,pulse,V);
        if(opposing!=0){
            // A completed digital tap may replace an earlier opposite tap
            // of this same pad, not a canceled, held or different source.
            for(Map.Entry<Long,HidPulse> entry:pendingHidReleased.entrySet()){
                long priorIdentity=entry.getKey();
                if((int)(priorIdentity>>32)!=device)continue;
                HidPulse event=entry.getValue();
                int prior=event.bits&opposing;
                if(prior!=0&&event.time>downTime){
                    if((prior&H)!=0)pulse&=~H;
                    if((prior&V)!=0)pulse&=~V;
                }
            }
            final int superseded=opposite(0,pulse,H)|opposite(0,pulse,V);
            for(Map.Entry<Long,HidPulse> entry:pendingHidReleased.entrySet())
                if((int)(entry.getKey()>>32)==device)entry.getValue().bits&=~superseded;
            pendingHidReleased.values().removeIf(event->event.bits==0);
        }
        if(pulse!=0){
            HidPulse prior=pendingHidReleased.get(identity);
            if(prior==null)pendingHidReleased.put(identity,new HidPulse(pulse,downTime));
            else {prior.bits|=pulse;prior.time=Math.max(prior.time,downTime);}
        }
    }
    // A gesture keeps its completion when its Android source classification changes.
    private void rememberCompletedGesture(long identity,long downTime){
        Long previous=completedKeyGesture.remove(identity);
        completedKeyGesture.put(identity,previous==null?downTime:Math.max(previous,downTime));
        if(completedKeyGesture.size()>128)
            completedKeyGesture.remove(completedKeyGesture.keySet().iterator().next());
    }
    private static int direction(float v,int prev,int neg,int pos){
        if(!Float.isFinite(v))return 0;
        // Both analog sticks and quantized hats release at the neutral boundary.
        if((prev&pos)!=0?v>.35f:v>=.55f)return pos;
        if((prev&neg)!=0?v<-.35f:v<=-.55f)return neg;
        return 0;
    }
    private static int axisBits(int old,float x,float y,int channels){
        return ((channels&1)!=0?direction(x,old,LEFT,RIGHT):old&H)
            |((channels&2)!=0?direction(y,old,UP,DOWN):old&V);
    }
    public synchronized void motion(int device,float ax,float ay,float hx,float hy){
        motion(device,ax,ay,hx,hy,0,0,L,R,ALL_AXES);
    }
    private static int shoulder(float value,int old,int bit){
        // Match the remap chooser: exactly 35% is neutral. Some
        // quantized adapters can stop reporting at that value.
        return Float.isFinite(value)&&((old&bit)!=0?value>.35f:value>=.55f)?bit:0;
    }
    private boolean motion(int device,float ax,float ay,float hx,float hy,float lt,float rt,int leftTarget,int rightTarget,int channels){
        int old=axis.getOrDefault(device,0);
        int oldHat=hat.getOrDefault(device,0);
        int previous=old|oldHat|mappedTriggers.getOrDefault(device,0);
        int nextAxis=axisBits(old,ax,ay,channels);
        set(axis,device,nextAxis);
        int oldTriggers=physicalTriggers.getOrDefault(device,0);
        int triggers=((channels&16)!=0?shoulder(lt,oldTriggers,L):oldTriggers&L)
            |((channels&32)!=0?shoulder(rt,oldTriggers,R):oldTriggers&R);
        // Just like a short digital tap, a short analog button gesture
        // belongs to its pad even if another source already holds the bit.
        // Directions still use only the aggregate conflict policy.
        int newlyPressed=triggers&~oldTriggers;
        int newlyMapped=((newlyPressed&L)!=0?leftTarget:0)|((newlyPressed&R)!=0?rightTarget:0);
        latch(pendingMotion,device,newlyMapped&held&~(H|V));
        set(physicalTriggers,device,triggers);
        // Keep each gesture's admitted button until that physical trigger
        // releases. An unrelated sparse report may carry a different mapping.
        if((triggers&L)==0)heldLeftMapping.remove(device);
        else if((newlyPressed&L)!=0)set(heldLeftMapping,device,leftTarget);
        if((triggers&R)==0)heldRightMapping.remove(device);
        else if((newlyPressed&R)!=0)set(heldRightMapping,device,rightTarget);
        set(mappedTriggers,device,heldLeftMapping.getOrDefault(device,0)|heldRightMapping.getOrDefault(device,0));
        int nextHat=axisBits(oldHat,hx,hy,channels>>2);
        set(hat,device,nextHat);
        // Two separate same-pad taps (with neutral in between) are not
        // simultaneous. Keep the newer one on its axis, including triggers
        // remapped to directions. A direct reversal,
        // truly simultaneous opposites, and other pads retain their policy.
        int current=axis.getOrDefault(device,0)|hat.getOrDefault(device,0)|mappedTriggers.getOrDefault(device,0);
        int opposing=opposite(previous,current,H)|opposite(previous,current,V);
        if(opposing!=0)set(pendingMotion,device,pendingMotion.getOrDefault(device,0)&~opposing);
        changed();
        // As with digital keys, credit use on a newly engaged physical
        // control, not every noisy sample while the stick or trigger is held.
        return ((nextAxis&~old)|(nextHat&~oldHat)|newlyPressed)!=0;
    }
    private static int opposite(int previous,int current,int pair){
        int direction=current&pair;
        return (previous&pair)!=0||direction==0||direction==pair?0:pair^direction;
    }
    // One Android MOVE can contain history and the current axis sample. Hold the
    // input lock across the batch so the core sees the completed state and latched
    // edges, never an intermediate sample that Android delivered in the same event.
    interface MotionSamples {float axis(int sample,int channel);}
    interface MotionSampleTimes {long uptimeMillis(int sample);}
    synchronized boolean motionBatch(int device,int count,MotionSamples samples){
        return motionBatch(device,count,null,samples);
    }
    synchronized boolean motionBatch(int device,int count,MotionSampleTimes times,MotionSamples samples){
        return motionBatch(device,count,times,samples,false);
    }
    synchronized boolean motionBatch(int device,int count,MotionSampleTimes times,MotionSamples samples,boolean shoulders){
        return motionBatch(device,count,times,samples,shoulders,L,R);
    }
    synchronized boolean motionBatch(int device,int count,MotionSampleTimes times,MotionSamples samples,
                                     boolean shoulders,int leftTarget,int rightTarget){
        return motionBatch(device,count,times,
            (sample,channel)->channel<4||shoulders?samples.axis(sample,channel):0,
            ALL_AXES,leftTarget,rightTarget);
    }
    private static float sample(MotionSamples samples,int i,int channels,int channel){
        return (channels&(1<<channel))!=0?samples.axis(i,channel):0;
    }
    /** Channel mask distinguishes an axis missing from this HID source from a neutral sample. */
    synchronized boolean motionBatch(int device,int count,MotionSampleTimes times,MotionSamples samples,
                                     int channels,int leftTarget,int rightTarget){
        if(channels==0||count<=0)return false;
        boolean moved=false;
        Long cutoff=canceledMotionAt.get(device);
        Long retired=retiredHidBefore.get(device);
        long[] last=times==null?null:lastMotionTimes.computeIfAbsent(device,ignored->{
            long[] empty=new long[6];
            java.util.Arrays.fill(empty,Long.MIN_VALUE);
            return empty;
        });
        for(int i=0;i<count;i++){
            int present=channels;
            long time=last==null?0:times.uptimeMillis(i);
            if(last!=null){
                if(time<=hidWindowSince||(cutoff!=null&&time<=cutoff)||(retired!=null&&time<retired))continue;
                if(retired!=null&&time==retired)
                    present&=~retiredMotionChannels.getOrDefault(device,0);
                // Histories from different sources may overlap. Do not
                // roll back a shared axis or drop previously unseen axes.
                for(int ch=0;ch<last.length;ch++){
                    int bit=1<<ch;
                    if((present&bit)==0)continue;
                    if(time<last[ch])present&=~bit;
                }
                if(present==0)continue;
            }
            float ax=sample(samples,i,present,0),ay=sample(samples,i,present,1);
            float hx=sample(samples,i,present,2),hy=sample(samples,i,present,3);
            float lt=sample(samples,i,present,4),rt=sample(samples,i,present,5);
            // Malformed samples neither release a held axis nor supersede its timestamp.
            present&=(Float.isFinite(ax)?1:0)|(Float.isFinite(ay)?2:0)|
                (Float.isFinite(hx)?4:0)|(Float.isFinite(hy)?8:0)|
                (Float.isFinite(lt)?16:0)|(Float.isFinite(rt)?32:0);
            if(present==0)continue;
            if(last!=null)for(int ch=0;ch<last.length;ch++)if((present&(1<<ch))!=0)last[ch]=time;
            moved|=motion(device,ax,ay,hx,hy,lt,rt,leftTarget,rightTarget,present);
        }
        return moved;
    }
    /** Cancel only the joystick stream; a paired controller can still hold buttons. */
    synchronized void cancelMotion(int device) {
        clearMotion(device);
        changed();
    }
    synchronized void cancelMotion(int device,long uptimeMillis) {
        if(uptimeMillis<=hidWindowSince)return;
        Long retired=retiredHidBefore.get(device);
        // Disconnect already cleared the outgoing pad. A cancellation
        // stamped at that same tick cannot be attributed to its replacement.
        if(retired!=null&&uptimeMillis<=retired)return;
        Long previous=canceledMotionAt.get(device);
        // Replaying a retired cancellation must not erase a newer press.
        if(previous!=null&&uptimeMillis<=previous)return;
        // A delayed device-wide cancellation must not overwrite a newer sample
        // from any stream belonging to this same physical controller.
        long[] latest=lastMotionTimes.get(device);
        if(latest!=null)for(long accepted:latest)if(uptimeMillis<accepted)return;
        canceledMotionAt.put(device,uptimeMillis);
        cancelMotion(device);
    }
    private void clearMotion(int device) {
        axis.remove(device);hat.remove(device);physicalTriggers.remove(device);mappedTriggers.remove(device);
        heldLeftMapping.remove(device);heldRightMapping.remove(device);pendingMotion.remove(device);
    }
    synchronized void disconnect(int device,long uptimeMillis){
        Long prior=retiredHidBefore.remove(device);
        long boundary=prior==null?uptimeMillis:Math.max(prior,uptimeMillis);
        if(prior==null||prior!=boundary)retiredMotionChannels.remove(device);
        long[] motion=lastMotionTimes.get(device);
        int retiredChannels=0;
        if(motion!=null)for(int ch=0;ch<motion.length;ch++)
            if(motion[ch]==boundary)retiredChannels|=1<<ch;
        // Only channels actually observed at this tick are ambiguous. An
        // unseen axis can report immediately on the newly connected pad.
        if(retiredChannels!=0)retiredMotionChannels.merge(device,retiredChannels,(a,b)->a|b);
        retiredHidBefore.put(device,boundary);
        if(retiredHidBefore.size()>64){
            int oldest=retiredHidBefore.keySet().iterator().next();
            retiredHidBefore.remove(oldest);
            retiredMotionChannels.remove(oldest);
        }
        // Millisecond equality alone cannot reject a genuinely new button.
        // Keep the exact old DOWN evidence where the cutoff cannot help:
        // a queued duplicate could otherwise restore a cleared input bit.
        rememberRetirementBoundary(device,boundary,heldHidGesture);
        rememberRetirementBoundary(device,boundary,heldFallbackGesture);
        forgetDevice(device,boundary);
    }
    private void rememberRetirementBoundary(int device,long boundary,Map<Long,Long> lane){
        for(Map.Entry<Long,Long> entry:lane.entrySet())
            if((int)(entry.getKey()>>32)==device&&entry.getValue()==boundary)
                rememberCompletedGesture(entry.getKey(),boundary);
    }
    public synchronized void disconnect(int device) {
        forgetDevice(device,null);
    }
    private void forgetDevice(int device,Long boundary) {
        key.entrySet().removeIf(e->(int)(e.getKey()>>32)==device);
        heldHidGesture.keySet().removeIf(identity->(int)(identity>>32)==device);
        heldFallbackGesture.keySet().removeIf(identity->(int)(identity>>32)==device);
        completedKeyGesture.entrySet().removeIf(entry->(int)(entry.getKey()>>32)==device
            &&(boundary==null||entry.getValue().longValue()!=boundary));
        pendingKeyActive.keySet().removeIf(identity->(int)(identity>>32)==device);
        pendingKeyReleased.keySet().removeIf(identity->(int)(identity>>32)==device);
        pendingHidReleased.keySet().removeIf(identity->(int)(identity>>32)==device);
        clearMotion(device);canceledMotionAt.remove(device);lastMotionTimes.remove(device);pendingDevices.remove(device);changed();
    }
    public synchronized void cancelTouch(){
        touch.clear();pendingTouch=0;changed();
    }
    synchronized void clearAt(long uptimeMillis){
        hidWindowSince=Math.max(hidWindowSince,uptimeMillis);
        clear();
    }
    public synchronized void clear(){
        touch.clear();key.clear();heldHidGesture.clear();heldFallbackGesture.clear();canceledMotionAt.clear();lastMotionTimes.clear();axis.clear();hat.clear();physicalTriggers.clear();mappedTriggers.clear();heldLeftMapping.clear();heldRightMapping.clear();pendingDevices.clear();pendingMotion.clear();pendingKeyActive.clear();pendingKeyReleased.clear();pendingHidReleased.clear();held=pendingTouch=0;
    }
    public synchronized int frame(){
        // Presses shorter than a render clock tick still affect one guest frame.
        int pending=pendingTouch;
        for(int bits:pendingDevices.values())pending|=bits;
        for(int bits:pendingMotion.values())pending|=bits;
        for(int bits:pendingKeyActive.values())pending|=bits;
        for(int bits:pendingKeyReleased.values())pending|=bits;
        for(HidPulse pulse:pendingHidReleased.values())pending|=pulse.bits;
        // A short, finished direction may still be latched when the stick
        // reverses. It must not mask the currently held opposite.
        if((held&H)!=0)pending&=~H;
        if((held&V)!=0)pending&=~V;
        pendingDevices.clear();pendingMotion.clear();pendingKeyActive.clear();pendingKeyReleased.clear();pendingHidReleased.clear();pendingTouch=0;
        return normalize(held|pending);
    }
    public synchronized int held(){return held;}
}
