package com.gitsnup.mgbaandroid;

/** Local invitation deadline, measured by Android elapsed realtime (including sleep). */
final class ClassicInvitationDeadline {
    static final long TTL_MS=90_000;
    private final long started;
    ClassicInvitationDeadline(long started){this.started=started;}
    boolean fresh(long now){
        return started>=0 && now>=started && now-started<TTL_MS;
    }
}
