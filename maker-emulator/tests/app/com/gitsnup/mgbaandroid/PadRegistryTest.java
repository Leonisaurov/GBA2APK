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
        check(!r.note(7,"beta")&&r.note(7,"alpha")&&r.used(a)&&!r.used(b));
        check(!r.refresh(Arrays.asList(b,new PadRegistry.Pad(7,"alpha","Game Pad")),-1));
        check(r.owns(a)&&r.used(a));
        PadRegistry.Pad changed=new PadRegistry.Pad(7,"alpha","Game Pad");
        check(r.refresh(Arrays.asList(changed,b),7)&&!r.owns(a)&&r.owns(changed)&&!r.used(changed));
        check(r.note(9,"beta")&&r.used(b));
        check(r.refresh(Collections.singletonList(changed),9)&&!r.owns(b)&&!r.used(b));
        PadRegistry.Pad replacement=new PadRegistry.Pad(9,"other","\u202e\t");
        check(r.refresh(Arrays.asList(replacement,changed),9)&&replacement.name.equals("Mando"));
        check(!r.note(9,"beta")&&r.note(9,"other")&&r.used(replacement));
        check(r.refresh(Collections.emptyList(),-1)&&!r.owns(replacement)&&!r.note(9,"other"));
        System.out.println("PASS HID registry labels, activity, duplicates, device change, removal, ID reuse and foreground rebuild");
    }
}
