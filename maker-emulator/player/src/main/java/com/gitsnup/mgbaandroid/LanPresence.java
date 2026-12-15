package com.gitsnup.mgbaandroid;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.function.LongSupplier;

/** UI-thread-only state for Cable Link's opt-in Wi-Fi presence. No socket authority. */
final class LanPresence {
    enum Mode { OFF, SEARCH, AVAILABLE }
    interface Port {
        void start(Mode mode, long epoch);
        void stop(long epoch);
    }
    static final long WINDOW_MS = 60_000;
    static final long PEER_MS = 15_000;
    private static final int LIMIT = 24;
    private final Port port;
    private final LongSupplier clock;
    private final LinkedHashMap<String, Row> rows = new LinkedHashMap<>();
    private Mode mode = Mode.OFF;
    private long epoch, deadline;
    static final class Row {
        final String id, alias;
        private final long deadline;
        Row(String id, String alias, long deadline) {
            this.id=id; this.alias=alias; this.deadline=deadline;
        }
        @Override public String toString(){return alias;}
    }
    LanPresence(Port port, LongSupplier monotonicMillis) { this.port=port; clock=monotonicMillis; }
    boolean consent(Mode next, boolean permitted, boolean foreground, boolean localWifi) {
        stop();
        if (next==null || next==Mode.OFF || !permitted || !foreground || !localWifi) return false;
        mode=next;
        deadline=clock.getAsLong()+WINDOW_MS;
        long generation=++epoch;
        try { port.start(next,generation); }
        catch (RuntimeException e) { stop(); return false; }
        return mode==next && generation==epoch;
    }
    void stop() {
        Mode before=mode;
        long old=epoch++;
        mode=Mode.OFF;
        rows.clear();
        if (before!=Mode.OFF) port.stop(old);
    }
    void tick() {
        long now=clock.getAsLong();
        if (mode!=Mode.OFF && now>=deadline) stop();
        rows.values().removeIf(r->now>=r.deadline);
    }
    long deadline() { return deadline; }
    boolean searching(long callbackEpoch) {
        tick();
        return epoch==callbackEpoch&&mode==Mode.SEARCH;
    }
    boolean available(long callbackEpoch) {
        tick();
        return epoch==callbackEpoch&&mode==Mode.AVAILABLE;
    }
    boolean finishAccepted(long callbackEpoch,Mode expected,Runnable retire,Runnable showResult) {
        tick();
        if(mode==Mode.OFF||mode!=expected||epoch!=callbackEpoch)return false;
        // Retire the whole search/advertisement and its timers before
        // mounting an informational result that no longer owns any NSD.
        retire.run();
        showResult.run();
        return true;
    }
    void heard(long callbackEpoch,String id,String alias) {
        add(callbackEpoch,id,alias,false);
    }
    boolean heardUntilLost(long callbackEpoch,String id,String alias) {
        return add(callbackEpoch,id,alias,true);
    }
    private boolean add(long callbackEpoch,String id,String alias,boolean untilLost) {
        tick();
        if (mode!=Mode.SEARCH || epoch!=callbackEpoch || !validId(id) || !validAlias(alias)) return false;
        Row previous=rows.get(id);
        if (previous==null && rows.size()>=LIMIT) return false;
        // Repeated notifications of the same appearance do not retire a
        // selection; losing it or changing its displayed alias does.
        if (untilLost && previous!=null && previous.deadline==deadline && previous.alias.equals(alias)) return true;
        rows.put(id,new Row(id,alias,untilLost?deadline:clock.getAsLong()+PEER_MS));
        return true;
    }
    boolean lost(long callbackEpoch,String id,String alias) {
        if (mode!=Mode.SEARCH || epoch!=callbackEpoch) return false;
        Row expected=rows.get(id);
        // A loss names one advertised appearance, not every use of its ID.
        if(expected==null || !expected.alias.equals(alias))return false;
        rows.remove(id);
        return true;
    }
    List<Row> visible() { tick(); return new ArrayList<>(rows.values()); }
    Row select(String id) { tick(); return rows.get(id); }
    boolean selected(Row expected) { return expected!=null && select(expected.id)==expected; }
    Row clicked(Object bound,Row position) {
        return bound==position && selected(position)?position:null;
    }
    private static boolean validId(String s) { return s!=null && s.length()==32 && s.matches("[a-f0-9]+"); }
    private static boolean validAlias(String s) {
        return s!=null && s.length()<=24 && s.matches("[\\p{L}\\p{N}][\\p{L}\\p{N} _-]*") &&
            s.getBytes(java.nio.charset.StandardCharsets.UTF_8).length<=48;
    }
}
