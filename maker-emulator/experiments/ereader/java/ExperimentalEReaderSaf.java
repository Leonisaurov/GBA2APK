package com.gitsnup.mgbaandroid;
import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import java.io.IOException;
import java.io.InputStream;

/** No production Activity, manifest permission, or JNI entry point calls this prototype. */
final class ExperimentalEReaderSaf {
    private ExperimentalEReaderSaf() {}
    static Intent picker() {
        return new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType("*/*").putExtra(Intent.EXTRA_LOCAL_ONLY,true);
    }
    /** Read off the UI/core owners. Caller must handle cancel. */
    static byte[] read(Activity activity, Intent result) throws IOException {
        Uri uri=result==null?null:result.getData();
        if (uri==null || !"content".equals(uri.getScheme()) || result.getClipData()!=null)
            throw new IOException("Elige un único documento raw local");
        try (InputStream stream=activity.getContentResolver().openInputStream(uri)) {
            return EReaderRaw.read(stream);
        } catch (SecurityException denied) {
            throw new IOException("No se pudo leer el documento elegido",denied);
        }
    }
}
