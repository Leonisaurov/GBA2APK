package com.gitsnup.mgbaandroid;
import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import java.io.IOException;

/** No production Activity, manifest permission, or JNI entry point calls this prototype. */
final class ExperimentalEReaderSaf {
    private ExperimentalEReaderSaf() {}
    static Intent picker() {
        return new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType("*/*").putExtra(Intent.EXTRA_LOCAL_ONLY,true);
    }
    /** Invoke on the Activity thread. The caller owns a non-overlapping range. */
    static boolean launch(Activity activity, EReaderPickerRequests requests,
                          EReaderImportOwner owner, EReaderPlayerBoundary player) {
        if (!player.mayOpen()) return false;
        EReaderPickerRequests.Request request=requests.begin(owner);
        if(request==null)return false;
        if(!player.opened(request.token)){
            requests.cancel(request); return false;
        }
        try {
            activity.startActivityForResult(picker(),request.code);
            return true;
        } catch (android.content.ActivityNotFoundException | SecurityException ex) {
            requests.cancel(request);
            player.cancelled(request.token);
            return false;
        }
    }
    static boolean onResult(Activity activity, int requestCode, int resultCode, Intent result,
                            EReaderPickerRequests requests, EReaderImportOwner currentOwner,
                            EReaderPlayerBoundary player,java.util.concurrent.Executor reader) {
        EReaderPickerRequests.Request request=requests.take(requestCode,currentOwner);
        if(request==null||!player.acceptsResult(request.token))return false;
        if(resultCode!=Activity.RESULT_OK) player.cancelled(request.token);
        deliver(activity,resultCode,result,request.token,request.owner,reader);
        return true;
    }
    /** The result handler calls this only with its original, session-local token. */
    private static void deliver(Activity activity, int resultCode, Intent result, long token,
                        EReaderImportOwner handoff, java.util.concurrent.Executor reader) {
        if (resultCode != Activity.RESULT_OK) {
            handoff.cancel(token);
            return;
        }
        Uri uri = result == null ? null : result.getData();
        if (uri == null || !"content".equals(uri.getScheme()) || result.getClipData() != null) {
            // Invalid success is an error, distinct from a cancelled picker.
            handoff.selected(token, Thread.currentThread(),
                () -> { throw new IOException("Elige un único documento raw local"); }, reader);
            return;
        }
        android.content.ContentResolver resolver = activity.getContentResolver();
        handoff.selected(token, Thread.currentThread(), () -> resolver.openInputStream(uri), reader);
    }
}
