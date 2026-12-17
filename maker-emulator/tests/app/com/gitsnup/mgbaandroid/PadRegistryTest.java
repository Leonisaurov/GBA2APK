package com.gitsnup.mgbaandroid;

import java.util.Arrays;
import java.util.Collections;

public final class PadRegistryTest {
    private static void check(boolean p){if(!p)throw new AssertionError();}
    public static void main(String[] args){
        PadRegistry r=new PadRegistry();
        PadRegistry.Pad a=new PadRegistry.Pad(7,"alpha","Game\nPad\u202e");
        PadRegistry.Pad b=new PadRegistry.Pad(9,"beta","Game Pad");
        check(r.refresh(Arrays.asList(b,a),-1));
        check(a.name.equals("Game Pad")&&r.snapshot().get(0)==a&&r.snapshot().get(1)==b);
        check(!r.note(7,"beta","Game Pad")&&r.note(7,"alpha","Game Pad")&&r.used(a)&&!r.used(b));
        check(!r.refresh(Arrays.asList(b,new PadRegistry.Pad(7,"alpha","Game Pad")),-1));
        check(r.owns(a)&&r.used(a));
        PadRegistry.Pad changed=new PadRegistry.Pad(7,"alpha","Game Pad");
        check(r.refresh(Arrays.asList(changed,b),7)&&!r.owns(a)&&r.owns(changed)&&!r.used(changed));
        check(r.note(9,"beta","Game Pad")&&r.used(b));
        check(r.refresh(Collections.singletonList(changed),9)&&!r.owns(b)&&!r.used(b));
        PadRegistry.Pad replacement=new PadRegistry.Pad(9,"other","\u202e\t");
        check(r.refresh(Arrays.asList(replacement,changed),9)&&replacement.name.equals("Mando"));
        check(!r.note(9,"beta","Game Pad")&&r.note(9,"other","Mando")&&r.used(replacement));
        check(r.refresh(Collections.emptyList(),-1)&&!r.owns(replacement)&&!r.note(9,"other","Mando"));
        // Identical descriptors persist across replacement, but an old label
        // must not move “Último usado” to the new physical chooser row.
        r.refresh(Arrays.asList(a,b),-1);
        r.note(9,"beta","Game Pad");
        check(!r.note(7,"alpha","Retired Pad")&&r.used(b)&&!r.used(a));
        check(r.note(7,"alpha","Game\nPad")&&r.used(a));
        PadRegistry.Pad renamed=new PadRegistry.Pad(7,"alpha","Current Pad");
        check(r.note(7,"alpha","Current Pad",()->r.refresh(Arrays.asList(renamed,b),-1))
            &&r.used(renamed)&&!r.owns(a));
        clippedNamesDoNotAuthorizeStaleEvents();
        profileReconnect();
        inputBeforeAddCallback();
        check(a.matchesCurrent("alpha","Game Pad"));
        check(a.matchesCurrent("alpha","Game\nPad\u202e"));
        check(!a.matchesCurrent("alpha","Bluetooth Controller"));
        check(!a.matchesCurrent("different","Game Pad"));
        check(a.ownsEvent(7,"alpha","Game\nPad"));
        check(!a.ownsEvent(7,"alpha","Retired Pad")&&!a.ownsEvent(9,"alpha","Game Pad")
            &&!a.ownsEvent(7,"different","Game Pad"));
        System.out.println("PASS HID registry labels, activity, duplicates, device change, removal, ID reuse and foreground rebuild; profile reuse, twin edit lock, released held and pending input");
    }

    private static void clippedNamesDoNotAuthorizeStaleEvents(){
        PadRegistry r=new PadRegistry();
        String prefix=String.join("",Collections.nCopies(5,"Controller "));
        String former=prefix+"USB", current=prefix+"Bluetooth";
        PadRegistry.Pad old=new PadRegistry.Pad(7,"reused",former);
        PadRegistry.Pad newer=new PadRegistry.Pad(7,"reused",current);
        check(old.name.equals(newer.name)&&old.name.codePointCount(0,old.name.length())==48);
        r.refresh(Collections.singletonList(old),-1);
        check(r.note(7,"reused",former)&&r.used(old));
        if(old.ownsEvent(7,"reused",current))
            throw new AssertionError("different HID name remained authorized because both labels were clipped");
        check(r.note(7,"reused",current,()->r.refresh(Collections.singletonList(newer),-1)));
        check(!r.owns(old)&&r.editable(newer)&&r.used(newer));
        check(!r.note(7,"reused",former)&&r.used(newer));
        check(!r.refresh(Collections.singletonList(new PadRegistry.Pad(7,"reused",current)),-1));
        check(r.used(newer));
    }

    private static void profileReconnect(){
        PadRegistry r=new PadRegistry();
        InputState input=new InputState();
        java.util.HashMap<String,Integer> prefs=new java.util.HashMap<String,Integer>();
        PadRegistry.Pad old=new PadRegistry.Pad(20,"same","Mando");
        PadRegistry.Pad other=new PadRegistry.Pad(21,"different","Mando");
        PadRegistry.Pad replacement=new PadRegistry.Pad(35,"same","Mando");
        PadRegistry.Pad twin=new PadRegistry.Pad(36,"same","Mando");
        final int button=96;
        r.refresh(Arrays.asList(old,other),-1);
        check(r.editable(old)&&r.editable(other)); // UI names alone don't collide.
        prefs.put(GamepadProfile.bindingKey(old.descriptor,button),InputState.B);
        prefs.put(GamepadProfile.bindingKey(other.descriptor,button),InputState.L);

        input.key(old.id,button,mapped(prefs,old,button));
        input.motion(old.id,1,0,0,0);
        input.key(other.id,button,mapped(prefs,other,button));
        check(input.held()==(InputState.B|InputState.RIGHT|InputState.L));
        input.disconnect(old.id);
        r.refresh(Collections.singletonList(other),old.id);
        check(!r.editable(old)&&input.held()==InputState.L&&input.frame()==InputState.L);
        r.refresh(Arrays.asList(other,replacement),replacement.id);
        check(r.editable(replacement)&&mapped(prefs,replacement,button)==InputState.B);
        check(input.frame()==InputState.L); // Reconnect restores bindings, not the old press.
        input.key(replacement.id,button,mapped(prefs,replacement,button));
        check(input.frame()==(InputState.B|InputState.L));
        input.disconnect(replacement.id);
        r.refresh(Arrays.asList(other,replacement,twin),twin.id);
        check(!r.editable(replacement)&&!r.editable(twin)&&r.editable(other));
        check(mapped(prefs,twin,button)==InputState.B); // Android shares this stored profile.
        r.refresh(Arrays.asList(other,twin),replacement.id);
        check(!r.editable(replacement)&&r.editable(twin));
        prefs.keySet().removeIf(k->k.startsWith(GamepadProfile.bindingPrefix(twin.descriptor)));
        check(mapped(prefs,twin,button)==InputState.A&&mapped(prefs,replacement,button)==InputState.A);
        check(mapped(prefs,other,button)==InputState.L); // Reset leaves other profiles intact.
    }

    private static int mapped(java.util.Map<String,Integer> prefs,PadRegistry.Pad pad,int button){
        return GamepadProfile.mapped(prefs.getOrDefault(GamepadProfile.bindingKey(pad.descriptor,button),0),InputState.A);
    }
    private static void inputBeforeAddCallback(){
        PadRegistry r=new PadRegistry();
        PadRegistry.Pad fresh=new PadRegistry.Pad(3,"controller","Pad");
        PadRegistry.Pad retired=new PadRegistry.Pad(3,"old","Pad");
        int[] scans={0};
        Runnable reconcile=()->{scans[0]++;r.refresh(Collections.singletonList(fresh),-1);};
        check(r.note(fresh.id,fresh.descriptor,fresh.name,reconcile)&&r.used(fresh));
        check(scans[0]==1);
        check(!r.note(fresh.id,fresh.descriptor,fresh.name,reconcile)&&scans[0]==1);
        check(!r.refresh(Collections.singletonList(new PadRegistry.Pad(3,"controller","Pad")),-1));
        check(r.used(fresh)); // Late add callback sees the same snapshot, not a new lease.
        check(!r.note(retired.id,retired.descriptor,retired.name,reconcile)&&r.used(fresh));
    }
}
