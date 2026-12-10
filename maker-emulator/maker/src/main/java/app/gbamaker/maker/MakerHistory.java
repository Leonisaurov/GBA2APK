package app.gbamaker.maker;

import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.UriPermission;
import android.net.Uri;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/** Private, bounded history of SAF references; this class never stores ROM bytes. */
public final class MakerHistory {
    private static final int LIMIT = 20;
    private static final int READ = Intent.FLAG_GRANT_READ_URI_PERMISSION;
    private static final Object LOCK = new Object(); // SharedPreferences is process-wide.
    private static final String RECORDS = "records_v1";
    private static final String OWNED = "read_grants_acquired_by_history";
    private final Store store;
    private final Grants grants;

    public enum ReadState { AVAILABLE, NO_PERSISTED_READ, UNAVAILABLE }

    public static final class Entry {
        public final String id, romName, patchName, label, packageName;
        public final Uri romUri, patchUri, iconUri;

        private Entry(String id, Uri romUri, String romName, Uri patchUri, String patchName,
                      Uri iconUri, String label, String packageName) {
            this.id = id;
            this.romUri = romUri;
            this.romName = romName;
            this.patchUri = patchUri;
            this.patchName = patchName;
            this.iconUri = iconUri;
            this.label = label;
            this.packageName = packageName;
        }

        public String displayName() {
            if (!label.isEmpty()) return label;
            return patchUri == null ? romName : romName + " + " + patchName;
        }
    }

    interface Store {
        String records();
        Set<String> owned();
        boolean commit(String records, Set<String> owned);
    }

    interface Grants {
        boolean hasRead(Uri uri);
        void takeRead(Uri uri);
        void releaseRead(Uri uri);
        InputStream open(Uri uri) throws FileNotFoundException;
    }

    MakerHistory(Store store, Grants grants) {
        this.store = store;
        this.grants = grants;
    }

    public MakerHistory(Context context) {
        final SharedPreferences prefs = context.getSharedPreferences("maker_history", Context.MODE_PRIVATE);
        final ContentResolver resolver = context.getContentResolver();
        store = new Store() {
            public String records() { return prefs.getString(RECORDS, "[]"); }
            public Set<String> owned() { return prefs.getStringSet(OWNED, Collections.emptySet()); }
            public boolean commit(String records, Set<String> owned) {
                return prefs.edit().putString(RECORDS, records).putStringSet(OWNED, owned).commit();
            }
        };
        grants = new Grants() {
            public boolean hasRead(Uri uri) {
                for (UriPermission permission : resolver.getPersistedUriPermissions()) {
                    if (permission.isReadPermission() && uri.equals(permission.getUri())) return true;
                }
                return false;
            }
            public void takeRead(Uri uri) { resolver.takePersistableUriPermission(uri, READ); }
            public void releaseRead(Uri uri) { resolver.releasePersistableUriPermission(uri, READ); }
            public InputStream open(Uri uri) throws FileNotFoundException {
                return resolver.openInputStream(uri);
            }
        };
    }

    public List<Entry> list() throws IOException {
        synchronized (LOCK) { return Collections.unmodifiableList(decode(store.records())); }
    }

    /**
     * Call only with URIs returned from a user's ACTION_OPEN_DOCUMENT selections
     * or taken from a previous Entry. Run off the UI thread. A provider may not
     * offer a persistable grant; the named record still helps the user reselect.
     */
    public Entry save(Uri rom, String romName, Uri patch, String patchName, Uri icon,
                      String label, String packageName) throws IOException {
        return saveReplacing(null, rom, romName, patch, patchName, icon, label, packageName);
    }

    /** Replaces a record after the user explicitly reselects a document. */
    public Entry saveReplacing(String oldId, Uri rom, String romName, Uri patch, String patchName,
                               Uri icon, String label, String packageName) throws IOException {
        rom = requireContent(rom);
        patch = patch == null ? null : requireContent(patch);
        icon = icon == null ? null : requireContent(icon);
        synchronized (LOCK) {
            List<Entry> entries = decode(store.records());
            String profile=clip(packageName);
            String existingId = null;
            for (Entry e : entries) {
                if (existingIdFor(e,rom,patch,profile)) existingId = e.id;
            }
            String id = oldId != null ? oldId : existingId;
            for (int i = entries.size() - 1; i >= 0; i--) {
                Entry e = entries.get(i);
                if (e.id.equals(id) || existingIdFor(e, rom, patch, profile)) entries.remove(i);
            }
            Entry result = new Entry(id == null ? UUID.randomUUID().toString() : id,
                    rom, name(romName, "ROM"), patch, patch == null ? "" : name(patchName, "Parche"),
                    icon, clip(label), profile);
            entries.add(0, result);
            while (entries.size() > LIMIT) entries.remove(entries.size() - 1);
            Set<String> owned = new LinkedHashSet<>(store.owned());
            // First commit the saved entry. Only then acquire any new grant, recording
            // ownership intent before the OS call so interruption cannot strand it.
            write(entries, owned);
            for (String raw : references(Collections.singletonList(result))) {
                Uri uri = Uri.parse(raw);
                if (grants.hasRead(uri)) continue; // never take ownership of preexisting grants
                boolean added = owned.add(raw);
                if (added) write(entries, owned);
                try { grants.takeRead(uri); }
                catch (SecurityException | IllegalArgumentException ignored) {
                    if (added) {
                        owned.remove(raw);
                        write(entries, owned);
                    }
                }
            }
            cleanup(entries, owned);
            return result;
        }
    }

    public void forget(String id) throws IOException {
        synchronized (LOCK) {
            List<Entry> entries = decode(store.records());
            Set<String> owned = new LinkedHashSet<>(store.owned());
            entries.removeIf(e -> e.id.equals(id));
            write(entries, owned); // Preserve shared grants if this commit fails.
            cleanup(entries, owned);
        }
    }

    /** True only for a currently persisted READ grant, not proof the file still exists. */
    public boolean hasReadGrant(Uri uri) {
        return isContent(uri) && grants.hasRead(uri);
    }

    /** Call off the UI thread. Does not read any bytes. */
    public ReadState readState(Uri uri) {
        if (!hasReadGrant(uri)) return ReadState.NO_PERSISTED_READ;
        try (InputStream input = grants.open(uri)) {
            return input == null ? ReadState.UNAVAILABLE : ReadState.AVAILABLE;
        } catch (IOException | RuntimeException ignored) {
            return ReadState.UNAVAILABLE;
        }
    }

    private void cleanup(List<Entry> entries, Set<String> owned) throws IOException {
        Set<String> retained = references(entries);
        boolean changed = false;
        for (String raw : new ArrayList<>(owned)) {
            if (retained.contains(raw)) continue;
            Uri uri = Uri.parse(raw);
            try {
                if (isContent(uri) && grants.hasRead(uri)) grants.releaseRead(uri);
                changed |= owned.remove(raw);
            } catch (SecurityException | IllegalArgumentException ignored) {
                // Preserve tracking and retry on a later mutation if the grant still exists.
            }
        }
        if (changed) write(entries, owned);
    }

    private void write(List<Entry> entries, Set<String> owned) throws IOException {
        if (!store.commit(encode(entries), new LinkedHashSet<>(owned))) {
            throw new IOException("No se pudo guardar el historial privado.");
        }
    }

    private static Set<String> references(List<Entry> entries) {
        Set<String> values = new LinkedHashSet<>();
        for (Entry e : entries) {
            values.add(e.romUri.toString());
            if (e.patchUri != null) values.add(e.patchUri.toString());
            if (e.iconUri != null) values.add(e.iconUri.toString());
        }
        return values;
    }

    private static boolean existingIdFor(Entry e, Uri rom, Uri patch,String profile) {
        return rom.equals(e.romUri) && same(patch, e.patchUri) && e.packageName.equals(profile);
    }

    private static boolean same(Uri a, Uri b) { return a == null ? b == null : a.equals(b); }

    private static boolean isContent(Uri uri) {
        return uri != null && ContentResolver.SCHEME_CONTENT.equals(uri.getScheme())
                && uri.getAuthority() != null && !uri.getAuthority().isEmpty();
    }

    private static Uri requireContent(Uri uri) throws IOException {
        if (!isContent(uri)) throw new IOException("Vuelve a seleccionar el archivo con el selector de Android.");
        return uri;
    }

    private static String clip(String value) {
        if (value == null) return "";
        value = value.trim();
        return value.length() > 255 ? value.substring(0, 255) : value;
    }

    private static String name(String value, String fallback) {
        value = clip(value);
        return value.isEmpty() ? fallback : value;
    }

    private static List<Entry> decode(String serialized) throws IOException {
        try {
            JSONArray array = new JSONArray(serialized);
            if (array.length() > LIMIT) throw new JSONException("History limit exceeded");
            List<Entry> entries = new ArrayList<>();
            for (int i = 0; i < array.length(); i++) {
                JSONObject v = array.getJSONObject(i);
                entries.add(new Entry(v.getString("id"), requireContent(Uri.parse(v.getString("rom"))),
                        v.getString("romName"), optional(v, "patch"), v.optString("patchName"),
                        optional(v, "icon"), v.optString("label"), v.optString("package")));
            }
            return entries;
        } catch (JSONException malformed) {
            throw new IOException("No se pudo leer el historial privado.", malformed);
        }
    }

    private static Uri optional(JSONObject v, String key) throws IOException {
        return v.has(key) ? requireContent(Uri.parse(v.optString(key))) : null;
    }

    private static String encode(List<Entry> entries) throws IOException {
        JSONArray array = new JSONArray();
        try {
            for (Entry e : entries) {
                JSONObject v = new JSONObject().put("id", e.id).put("rom", e.romUri.toString())
                        .put("romName", e.romName).put("patchName", e.patchName)
                        .put("label", e.label).put("package", e.packageName);
                if (e.patchUri != null) v.put("patch", e.patchUri.toString());
                if (e.iconUri != null) v.put("icon", e.iconUri.toString());
                array.put(v);
            }
        } catch (JSONException failure) {
            throw new IOException("No se pudo guardar el historial privado.", failure);
        }
        return array.toString();
    }
}
