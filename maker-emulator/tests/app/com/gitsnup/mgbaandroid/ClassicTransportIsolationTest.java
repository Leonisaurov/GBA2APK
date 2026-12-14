package com.gitsnup.mgbaandroid;

import static com.gitsnup.mgbaandroid.DirectCableAttempt.Transport.*;

final class ClassicTransportIsolationTest {
    private static void check(boolean yes){if(!yes)throw new AssertionError();}
    private static final class Clip implements ClassicInvitationRetention.Clipboard{
        ClassicInvitationRetention.Snapshot snapshot;
        ClassicInvitationRetention.Snapshot latest;
        boolean fail;
        int clears;
        @Override public ClassicInvitationRetention.Snapshot read(){return snapshot;}
        @Override public ClassicInvitationRetention.Snapshot readLatest(){return latest;}
        @Override public void clear(){if(fail)throw new SecurityException();++clears;}
    }
    private static void rejectRevokedBluetooth(){
        DirectCableAttempt cable=new DirectCableAttempt();
        long wifi=cable.reserve(WIFI);
        cable.complete(wifi);
        boolean granted=true; // checked once when the Bluetooth invitation began
        check(ClassicPermissionFence.canApprove(true,granted,true,false,()->true));
        granted=false; // revocation between dialog display and the host tap
        check(!ClassicPermissionFence.canApprove(true,granted,true,false,()->true));
        check(ClassicPermissionFence.mustCancelOnResume(true,granted));
        check(!ClassicPermissionFence.mustCancelOnResume(false,granted));
        int[] paths={0,0};
        ClassicPermissionFence.handoff(true,granted,true,false,()->true,()->false,()->paths[0]++,()->paths[1]++);
        check(paths[0]==0 && paths[1]==1 && cable.current(wifi) && !cable.starting());
        ClassicPermissionFence.handoff(true,true,true,false,()->true,()->false,()->paths[0]++,()->paths[1]++);
        check(paths[0]==1 && paths[1]==1); // intact stock grant still admits
    }
    private static void rejectLateInvitation(){
        long start=30_000;
        long end=start+ClassicInvitationDeadline.TTL_MS;
        ClassicInvitationDeadline lease=new ClassicInvitationDeadline(start);
        check(lease.fresh(start)&&lease.fresh(end-1));
        check(!lease.fresh(end)&&!lease.fresh(end+20_000)&&!lease.fresh(start-1));
        check(ClassicPermissionFence.canApprove(true,true,lease.fresh(end-1),false,()->true));
        check(!ClassicPermissionFence.canApprove(true,true,lease.fresh(end),false,()->true));
        int[] paths={0,0};
        // The owner returned after the user switched away. Even with a
        // valid permission and completed TLS, the delayed timer is no excuse.
        ClassicPermissionFence.handoff(true,true,lease.fresh(end+20_000),false,()->true,()->false,()->paths[0]++,()->paths[1]++);
        check(paths[0]==0&&paths[1]==1);
        ClassicInvitationDeadline fresh=new ClassicInvitationDeadline(end+20_000);
        ClassicPermissionFence.handoff(true,true,fresh.fresh(end+20_001),false,()->true,()->false,()->paths[0]++,()->paths[1]++);
        check(paths[0]==1&&paths[1]==1);
    }
    private static void rejectDeadTransportBeforePublication(){
        java.util.ArrayDeque<Runnable> ui=new java.util.ArrayDeque<>();
        java.util.concurrent.atomic.AtomicBoolean acceptedClosed=new java.util.concurrent.atomic.AtomicBoolean();
        int[] approvalsAndDrops={0,0};
        Runnable task=()->ClassicPermissionFence.handoff(true,true,true,false,()->true,acceptedClosed::get,
            ()->approvalsAndDrops[0]++,()->approvalsAndDrops[1]++);
        ui.add(task);
        acceptedClosed.set(true); // RX observes EOF before delayed UI invokes the handoff.
        ui.remove().run();
        check(approvalsAndDrops[0]==0&&approvalsAndDrops[1]==1);
        acceptedClosed.set(false);
        task.run();
        check(approvalsAndDrops[0]==1&&approvalsAndDrops[1]==1);
    }
    private static void rejectRemovedBondBeforeHandoff(){
        java.util.concurrent.atomic.AtomicBoolean bonded=new java.util.concurrent.atomic.AtomicBoolean(true);
        if(!ClassicPermissionFence.canApprove(true,true,true,false,bonded::get))
            throw new AssertionError("intact bond could not approve");
        int[] paths={0,0};
        Runnable delayed=()->ClassicPermissionFence.handoff(true,true,true,false,bonded::get,
            ()->false,()->paths[0]++,()->paths[1]++);
        bonded.set(false);
        delayed.run();
        if(paths[0]!=0||paths[1]!=1)throw new AssertionError("unpaired device admitted after approval");
        check(!ClassicPermissionFence.canApprove(true,true,true,false,()->{throw new SecurityException();}));
        check(!ClassicPermissionFence.canApprove(true,false,true,false,()->{throw new AssertionError("queried without permission");}));
        ClassicPermissionFence.handoff(true,true,false,false,()->{throw new AssertionError("stale attempt queried");},
            ()->false,()->paths[0]++,()->paths[1]++);
        check(paths[0]==0&&paths[1]==2);
        bonded.set(true);
        delayed.run();
        check(paths[0]==1&&paths[1]==2);
        System.out.println("PASS Bluetooth bond rechecked at approval and delayed handoff");
    }
    private static void authenticatedBluetoothWaitsForTheExactCoreReceipt(){
        java.util.concurrent.atomic.AtomicBoolean closed=new java.util.concurrent.atomic.AtomicBoolean();
        ClassicPermissionFence.Admission rejected=new ClassicPermissionFence.Admission(closed::get);
        if(rejected.ready())throw new AssertionError("TLS alone was presented as connected Bluetooth");
        check(rejected.complete(true,true,false)&&!rejected.ready());
        check(!rejected.complete(true,true,true)&&!rejected.ready());
        ClassicPermissionFence.Admission replacement=new ClassicPermissionFence.Admission(closed::get);
        check(!replacement.complete(false,true,true)&&!replacement.ready()); // stale callback from old cable
        check(replacement.complete(true,true,true)&&replacement.ready());
        check(!replacement.complete(true,true,false)&&replacement.ready()); // response is single-use
        closed.set(true);
        check(!replacement.ready());
        ClassicPermissionFence.Admission eof=new ClassicPermissionFence.Admission(closed::get);
        check(eof.complete(true,true,true)&&!eof.ready()); // EOF before queued UI callback
        closed.set(false);
        ClassicPermissionFence.Admission permissionRevoked=new ClassicPermissionFence.Admission(closed::get);
        check(permissionRevoked.complete(true,false,true)&&!permissionRevoked.ready());
        System.out.println("PASS Bluetooth TLS authentication does not announce readiness before exact live core admission");
    }
    public static void main(String[] args){
        authenticatedBluetoothWaitsForTheExactCoreReceipt();
        rejectDeadTransportBeforePublication();
        rejectRevokedBluetooth();
        rejectRemovedBondBeforeHandoff();
        rejectLateInvitation();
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
        c.snapshot=new ClassicInvitationRetention.Snapshot("owner-A","secret",1);
        check(!lease.clearOwned(c)&&c.clears==0); // verify tag unavailable, retry
        c.latest=new ClassicInvitationRetention.Snapshot("foreign","secret",1);
        check(lease.clearOwned(c)&&c.clears==0); // new clip after original snapshot
        c.snapshot=new ClassicInvitationRetention.Snapshot("owner-B","secret",1);
        c.latest=c.snapshot;
        check(lease.clearOwned(c)&&c.clears==0); // same text from another owner
        c.snapshot=new ClassicInvitationRetention.Snapshot("owner-A","changed",1);
        c.latest=c.snapshot;
        check(lease.clearOwned(c)&&c.clears==0); // matching tag, wrong text
        c.snapshot=new ClassicInvitationRetention.Snapshot("owner-A","secret",1);
        c.latest=new ClassicInvitationRetention.Snapshot("owner-A","new user text",1);
        check(lease.clearOwned(c)&&c.clears==0); // label copied, different text between reads
        c.latest=new ClassicInvitationRetention.Snapshot("owner-A","secret",2);
        check(lease.clearOwned(c)&&c.clears==0); // exact copied text but new snapshot timestamp
        c.latest=new ClassicInvitationRetention.Snapshot("owner-A",null,1);
        check(lease.clearOwned(c)&&c.clears==0); // type/item shape changed, same label
        c.latest=c.snapshot;
        c.fail=true;
        check(!lease.clearOwned(c)&&c.clears==0); // transient write denial
        c.fail=false;
        check(lease.clearOwned(c)&&c.clears==1); // exact lease after retry
        System.out.println("PASS scoped transport revocation in pending/live epochs and Bluetooth permission fences plus elapsed invitation expiry and clipboard retry");
    }
}
