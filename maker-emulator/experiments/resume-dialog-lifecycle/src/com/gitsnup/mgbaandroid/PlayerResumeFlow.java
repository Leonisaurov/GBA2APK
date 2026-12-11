package com.gitsnup.mgbaandroid;

import java.util.function.LongSupplier;

/**
 * Lifecycle and dialog seam. No access to a game's file format, core or transport.
 * The caller supplies its core-thread dispatcher and an endpoint bound to one owner.
 */
final class PlayerResumeFlow<P extends AutoCloseable> {
    interface Dispatch { boolean post(Runnable action); }
    interface Endpoint<P> {
        // Only on the core dispatcher. A generation-specific, nonblocking command.
        Attempt<P> prepare(boolean approved);
        // Only on the core dispatcher. True means ownership of proof transfers here.
        boolean adopt(Attempt<P> attempt, P proof);
        void closeGame();
    }
    interface Attempt<P> {
        // Only on the transport dispatcher. May block; cancel must unblock it.
        P connect() throws Exception;
        void cancel();
    }
    enum Stage { OFFER, PREPARING, WAITING, REFUSED, PAUSED, ADOPTED, CLOSED }
    private final class Entry {
        final long id, deadline;
        final Endpoint<P> endpoint;
        Stage stage;
        Attempt<P> attempt;
        Entry(long id, Endpoint<P> endpoint, long deadline, Stage stage) {
            this.id=id;this.endpoint=endpoint;this.deadline=deadline;this.stage=stage;
        }
    }
    private final Dispatch ui, core, network;
    private final DirectBattleResumeUi dialogs;
    private final LongSupplier clock;
    private long ids;
    private Entry current;
    private boolean destroyed;

    PlayerResumeFlow(DirectBattleResumeUi dialogs, Dispatch ui, Dispatch core,
                     Dispatch network, LongSupplier clock) {
        this.dialogs=dialogs;this.ui=ui;this.core=core;this.network=network;this.clock=clock;
    }

    void offer(Endpoint<P> endpoint, long deadline, boolean eligible) {
        if(endpoint==null)throw new NullPointerException("endpoint");
        final Entry old, fresh;
        synchronized(this) {
            if(destroyed)return;
            if(ids==Long.MAX_VALUE)throw new IllegalStateException("dialog generation exhausted");
            old=current;
            fresh=new Entry(++ids,endpoint,deadline,eligible&&clock.getAsLong()<deadline?Stage.OFFER:Stage.PAUSED);
            current=fresh;
        }
        retire(old);
        render(fresh,fresh.stage);
    }

    void pause() { invalidate(false); }
    void destroy() { invalidate(true); }

    /** Called by the existing owner timer; does not depend on I/O returning. */
    void expire() {
        final Entry due;
        synchronized(this) {
            due=current;
            if(due==null||clock.getAsLong()<due.deadline)return;
        }
        fail(due);
    }

    private void invalidate(boolean terminal) {
        final Entry old;
        synchronized(this) {if(terminal)destroyed=true;old=current;current=null;}
        retire(old);
    }

    private void retire(Entry old) {
        if(old==null)return;
        final Attempt<P> cancel;
        synchronized(this) {
            // A proof already adopted by the live owner is not a pending attempt.
            cancel=old.stage==Stage.ADOPTED?null:old.attempt;
            old.attempt=null;old.stage=Stage.CLOSED;
        }
        cancel(cancel);
        ui.post(()->dialogs.finish(old.id));
    }

    private boolean active(Entry e, Stage phase) { return current==e&&e.stage==phase&&!destroyed; }

    private void render(Entry e, Stage phase) {
        ui.post(()->{
            synchronized(this) {
                if(!active(e,phase))return;
                switch(phase) {
                    case OFFER: dialogs.offer(e.id,approve->choose(e,approve));break;
                    case WAITING: dialogs.waiting(e.id,()->cancelWaiting(e));break;
                    case REFUSED: case PAUSED: dialogs.stillPaused(e.id,()->closeGame(e));break;
                    case ADOPTED: dialogs.finish(e.id);break;
                    default: break;
                }
            }
        });
    }

    private void choose(Entry e, boolean approved) {
        synchronized(this) {
            if(!active(e,Stage.OFFER))return;
            if(clock.getAsLong()>=e.deadline) {
                e.stage=Stage.PAUSED;render(e,Stage.PAUSED);return;
            }
            e.stage=Stage.PREPARING;
        }
        if(!core.post(()->prepare(e,approved)))fail(e);
    }

    private void prepare(Entry e, boolean approved) {
        final Attempt<P> attempt;
        synchronized(this) {
            if(!active(e,Stage.PREPARING))return;
            if(clock.getAsLong()>=e.deadline) {fail(e);return;}
            Attempt<P> made;
            try{made=e.endpoint.prepare(approved);}catch(RuntimeException denied){made=null;}
            attempt=made;
            if(attempt==null){fail(e);return;}
            e.attempt=attempt;
            e.stage=approved?Stage.WAITING:Stage.REFUSED;
        }
        render(e,approved?Stage.WAITING:Stage.REFUSED);
        if(!network.post(()->connect(e,attempt,approved)))fail(e);
    }

    private void connect(Entry e, Attempt<P> attempt, boolean approved) {
        final boolean expired;
        synchronized(this) {
            if(!active(e,approved?Stage.WAITING:Stage.REFUSED)||e.attempt!=attempt)return;
            expired=clock.getAsLong()>=e.deadline;
        }
        if(expired){fail(e);return;}
        P output;
        try{output=attempt.connect();}catch(Exception denied){output=null;}
        final P proof=output;
        if(!core.post(()->complete(e,attempt,approved,proof))) {
            release(proof);fail(e);
        }
    }

    private void complete(Entry e, Attempt<P> attempt, boolean approved, P proof) {
        boolean adopted=false, report=false;
        synchronized(this) {
            if(active(e,approved?Stage.WAITING:Stage.REFUSED)&&e.attempt==attempt) {
                if(approved&&proof!=null&&clock.getAsLong()<e.deadline) {
                    try{adopted=e.endpoint.adopt(attempt,proof);}catch(RuntimeException denied){adopted=false;}
                }
                e.attempt=null;
                e.stage=adopted?Stage.ADOPTED:Stage.PAUSED;
                report=true;
            }
        }
        if(!adopted)release(proof);
        if(report) {
            if(!adopted)cancel(attempt);
            render(e,adopted?Stage.ADOPTED:Stage.PAUSED);
        }
    }

    private void cancelWaiting(Entry e) { fail(e); }

    private void fail(Entry e) {
        final Attempt<P> attempt;
        synchronized(this) {
            if(current!=e||destroyed||e.stage==Stage.ADOPTED||e.stage==Stage.CLOSED||e.stage==Stage.PAUSED)return;
            attempt=e.attempt;e.attempt=null;e.stage=Stage.PAUSED;
        }
        cancel(attempt);
        render(e,Stage.PAUSED);
    }

    private void closeGame(Entry e) {
        final Attempt<P> pending;
        synchronized(this) {
            if(!active(e,Stage.PAUSED)&&!active(e,Stage.REFUSED))return;
            e.stage=Stage.CLOSED;pending=e.attempt;e.attempt=null;
        }
        cancel(pending);
        core.post(()->{
            synchronized(this) {
                if(current!=e||destroyed||e.stage!=Stage.CLOSED)return;
                e.endpoint.closeGame();
            }
        });
    }

    private static void cancel(Attempt<?> a) { if(a!=null)try{a.cancel();}catch(RuntimeException ignored){} }
    private static void release(AutoCloseable p) { if(p!=null)try{p.close();}catch(Exception ignored){} }
}
