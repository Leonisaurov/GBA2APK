package com.gitsnup.mgbaandroid;

import static com.gitsnup.mgbaandroid.DirectCableAttempt.Transport.*;

final class ClassicTransportIsolationTest {
    private static void check(boolean yes){if(!yes)throw new AssertionError();}
    private static final class Clip implements ClassicInvitationRetention.Clipboard{
        ClassicInvitationRetention.Snapshot snapshot;
        CharSequence latest;
        boolean fail;
        int clears;
        @Override public ClassicInvitationRetention.Snapshot read(){return snapshot;}
        @Override public CharSequence currentLabel(){return latest;}
        @Override public void clear(){if(fail)throw new SecurityException();++clears;}
    }
    public static void main(String[] args){
        DirectCableAttempt a=new DirectCableAttempt();
        long bluetooth=a.reserve(BLUETOOTH);
        check(a.starting()&&a.current(bluetooth)&&!a.revoke(WIFI)&&a.current(bluetooth));
        a.complete(bluetooth);
        check(!a.starting()&&!a.revoke(WIFI)&&a.current(bluetooth));
        check(a.revoke(BLUETOOTH)&&!a.current(bluetooth));
        long wifi=a.reserve(WIFI);
        a.complete(bluetooth);
        check(a.starting()&&a.current(wifi)&&!a.revoke(BLUETOOTH)&&a.current(wifi));
        check(a.revoke(WIFI)&&!a.current(wifi)&&!a.starting());
        long next=a.reserve(BLUETOOTH);
        a.complete(wifi);
        check(a.current(next)&&a.starting()&&a.revoke(null)&&!a.current(next)&&!a.starting());

        ClassicInvitationRetention lease=new ClassicInvitationRetention("owner-A","secret");
        Clip c=new Clip();
        check(!lease.clearOwned(c)&&c.clears==0); // API null, retry
        c.snapshot=new ClassicInvitationRetention.Snapshot("owner-A","secret");
        check(!lease.clearOwned(c)&&c.clears==0); // verify tag unavailable, retry
        c.latest="foreign";
        check(lease.clearOwned(c)&&c.clears==0); // new clip after original snapshot
        c.snapshot=new ClassicInvitationRetention.Snapshot("owner-B","secret");
        c.latest="owner-B";
        check(lease.clearOwned(c)&&c.clears==0); // same text from another owner
        c.snapshot=new ClassicInvitationRetention.Snapshot("owner-A","changed");
        c.latest="owner-A";
        check(lease.clearOwned(c)&&c.clears==0); // matching tag, wrong text
        c.snapshot=new ClassicInvitationRetention.Snapshot("owner-A","secret");
        c.fail=true;
        check(!lease.clearOwned(c)&&c.clears==0); // transient write denial
        c.fail=false;
        check(lease.clearOwned(c)&&c.clears==1); // exact lease after retry
        System.out.println("PASS scoped transport revocation in pending/live epochs and clipboard unavailable/foreign/retry cases");
    }
}
