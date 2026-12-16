package com.gitsnup.mgbaandroid;

public final class RumblePulseTest {
    private static void check(boolean condition){if(!condition)throw new AssertionError();}
    private static void check(boolean condition,String reason){if(!condition)throw new AssertionError(reason);}
    private static void controllerChoice(){
        RumblePulse.ControllerChoice current=new RumblePulse.ControllerChoice(7,"profile","Game\nPad");
        check(current.matches(7,"profile","Game Pad"),"normalization must match the visible picker label");
        check(!current.matches(7,"profile","Replacement"),"same handle and descriptor with a new name cannot select the old row");
        check(!current.matches(8,"profile","Game Pad"),"a different handle cannot adopt the offered controller");
        check(!current.matches(7,"other","Game Pad")&&!current.matches(7,null,"Game Pad"),
            "wrong or absent descriptors reject without reaching Android vibration");
        check(current.label().equals("Mando: Game Pad"),"input device control characters do not affect layout");
        StringBuilder astral=new StringBuilder();
        for(int i=0;i<49;i++)astral.appendCodePoint(0x1f642);
        RumblePulse.ControllerChoice longName=new RumblePulse.ControllerChoice(7,"profile",astral+"ABC");
        String label=longName.label();
        check(label.codePointCount(0,label.length())=="Mando: ".length()+48 &&
            label.endsWith("🙂"),"cap the visible label without breaking a code point");
        System.out.println("PASS rumble picker rejects renamed and replaced HID identities, bounds displayed names");
    }

    public static void main(String[] args){
        controllerChoice();
        RumblePulse p=new RumblePulse();
        p.focus(true);
        check(p.onFrame(0,0)==RumblePulse.IGNORE);
        check(p.onFrame(700,0)==255);
        for(int i=1;i<32;i++)check(p.onFrame(80,i)==RumblePulse.IGNORE);
        check(p.onFrame(80,32)==80);
        check(p.onFrame(-1,33)==RumblePulse.STOP);
        check(p.onFrame(0,34)==RumblePulse.IGNORE);
        check(p.onFrame(30,34)==30);
        check(p.stop());
        check(!p.stop());
        check(p.onFrame(30,35)==30);
        check(p.onFrame(47,0)==47); // clock reset must not lock the gate
        check(RumblePulse.DURATION_MS>RumblePulse.REFRESH_MS);
        check(RumblePulse.DURATION_MS<=50);
        focusCut();
        pickerLease();
        System.out.println("PASS rumble pulse amplitude, finite duration, rate limit, focus cut and resume, clock reset and hotplug picker ownership");
    }
    private static void focusCut(){
        RumblePulse p=new RumblePulse();
        check(p.onFrame(79,99)==RumblePulse.IGNORE,"no motor before first foreground focus");
        check(!p.focus(true)&&p.onFrame(79,100)==79,"foreground pulse");
        check(p.focus(false),"the active motor is canceled immediately");
        check(!p.focus(false),"a duplicate blur must not cancel twice");
        check(p.onFrame(180,101)==RumblePulse.IGNORE&&p.onFrame(180,150)==RumblePulse.IGNORE,
            "emulated frames during focus loss must not repulse");
        check(!p.focus(true)&&p.onFrame(53,151)==53,"a new post-focus sample resumes the motor");
        check(p.onFrame(0,152)==RumblePulse.STOP,"fresh zero retires the resumed pulse");
    }
    private static void pickerLease(){
        RumblePulse.Options opts=new RumblePulse.Options();
        RumblePulse.Options.Lease a=opts.open(new int[]{-2,-1,7,9});
        opts.retire(7);
        check(!opts.consume(a,7),"old equal-descriptor controller choice must not select a recycled motor");
        check(opts.consume(a,9),"unrelated pad remains valid");
        check(!opts.consume(a,9),"selection one-shot");
        RumblePulse.Options.Lease b=opts.open(new int[]{-2,-1,7});
        RumblePulse.Options.Lease c=opts.open(new int[]{-2,-1,7});
        opts.end(b);
        check(!opts.consume(b,7),"stale picker cannot select");
        check(opts.consume(c,7),"new dialog can choose reconnected pad");
        RumblePulse.Options.Lease d=opts.open(new int[]{-2,-1,7});
        opts.retire(7);
        opts.retire(-1);
        check(opts.consume(d,-1),"virtual callbacks never revoke handset");
        RumblePulse.Options.Lease e=opts.open(new int[]{-2,-1});
        opts.end(e);
        check(!opts.consume(e,-2),"dismissed picker cannot change destination");
        RumblePulse.Options.Lease paused=opts.open(new int[]{-2,-1,7,10,11});
        opts.retireControllers();
        opts.retireControllers();
        for(int id:new int[]{7,10,11})
            check(!opts.consume(paused,id),"background observation gap expires every controller row");
        check(opts.consume(paused,-1),"handset choice survives controller retirement");
        RumblePulse.Options.Lease resumed=opts.open(new int[]{-2,-1,7});
        check(!opts.consume(paused,7),"old picker cannot reopen on resume");
        check(opts.consume(resumed,7),"new picker may explicitly select the current controller");
        RumblePulse.Options.Lease off=opts.open(new int[]{-2,7});
        opts.retireControllers();
        check(opts.consume(off,-2),"off remains available after controller retirement");
    }
}
