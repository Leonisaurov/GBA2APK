package com.gitsnup.mgbaandroid;

/** Desktop tests for the exact selection checked before and after Android's asynchronous resolve. */
public final class LanPresenceSelectionTest {
    private static final String ID="00112233445566778899aabbccddeeff";
    private static void check(boolean yes,String message){if(!yes)throw new AssertionError(message);}
    public static void main(String[] args){
        long[] now={100L}, epoch={0L};
        LanPresence presence=new LanPresence(new LanPresence.Port(){
            public void start(LanPresence.Mode mode,long e){epoch[0]=e;}
            public void stop(long e){}
        },()->now[0]);
        check(presence.consent(LanPresence.Mode.SEARCH,true,true,true),"search starts");
        long first=epoch[0];
        presence.heardUntilLost(first,ID,"Jugador A");
        LanPresence.Row chosen=presence.select(ID);
        check(presence.selected(chosen),"selection authorizes current appearance");
        presence.heardUntilLost(first,ID,"Jugador A");
        check(presence.selected(chosen),"duplicate notice must not replace a selection");
        presence.lost(first,ID,"Jugador A");
        check(!presence.selected(chosen),"discovery loss must retire a pending resolution");
        presence.heardUntilLost(first,ID,"Jugador A");
        check(!presence.selected(chosen),"same ID reappearance must not revive a retired selection");
        LanPresence.Row reappeared=presence.select(ID);
        check(presence.selected(reappeared),"new explicit selection can resolve");
        presence.heardUntilLost(first,ID,"Jugador B");
        check(!presence.selected(reappeared),"display label changed during consent");
        LanPresence.Row renamed=presence.select(ID);
        check(!presence.lost(first,ID,"Jugador A")&&presence.selected(renamed),
            "delayed loss of old alias retired the current discovery target");
        check(!presence.heardUntilLost(first,ID,"invalid/alias")&&presence.selected(renamed),
            "unaccepted discovery must not replace the valid endpoint");
        check(presence.lost(first,ID,"Jugador B")&&!presence.selected(renamed),
            "loss of the exact alias does retire its selection");
        check(presence.heardUntilLost(first,ID,"Jugador B"),"same alias can reappear");
        check(!presence.selected(renamed),"retired selection does not revive on a valid reappearance");
        check(presence.consent(LanPresence.Mode.SEARCH,true,true,true),"replacement search starts");
        presence.heardUntilLost(epoch[0],ID,"Jugador B");
        presence.lost(first,ID,"Jugador B");
        check(!presence.selected(renamed)&&presence.select(ID)!=null,
            "old search selection/loss cannot affect fresh search");
        long acceptedEpoch=epoch[0];
        now[0]+=LanPresence.WINDOW_MS-1;
        check(!presence.searching(first)&&presence.searching(acceptedEpoch),
            "only the exact active search may publish a result");
        presence.lost(acceptedEpoch,ID,"Jugador B");
        check(presence.searching(acceptedEpoch),
            "a valid acknowledgment still counts when its peer stops advertising");
        now[0]++;
        check(!presence.searching(acceptedEpoch),
            "queued acknowledgment loses authority at the deadline without a previous tick");
        check(presence.consent(LanPresence.Mode.SEARCH,true,true,true),"new search after expired result");
        check(!presence.searching(acceptedEpoch)&&presence.searching(epoch[0]),
            "old result cannot stop the replacement");
        presence.heardUntilLost(epoch[0],ID,"Jugador B");
        LanPresence.Row last=presence.select(ID);
        now[0]+=LanPresence.WINDOW_MS;
        check(!presence.selected(last),"selection expired with its search window");
        check(presence.consent(LanPresence.Mode.AVAILABLE,true,true,true),"availability starts");
        long available=epoch[0];
        now[0]+=LanPresence.WINDOW_MS-1;
        check(presence.available(available),"decline must keep the original live availability");
        check(!presence.available(first),"delayed decline cannot affect the replacement availability");
        now[0]++;
        check(!presence.available(available),"decline cannot renew availability past the original deadline");
        System.out.println("PASS Link LAN presence selection: duplicate notices, exact alias loss, and invalid endpoints, old epoch, expiration");
    }
}
