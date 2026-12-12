package com.gitsnup.mgbaandroid;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;

/** Pure policy: an invite clipboard lease stores only an opaque tag and digest. */
final class ClassicInvitationRetention {
    private final String tag;
    private final byte[] proof;
    ClassicInvitationRetention(String tag,String code){this.tag=tag;proof=digest(code);}
    boolean matchingTag(CharSequence label){return label!=null&&tag.contentEquals(label);}
    boolean matchingCode(CharSequence code){return code!=null&&code.length()<=128&&
        MessageDigest.isEqual(proof,digest(code.toString()));}
    interface Clipboard {
        Snapshot read();
        Snapshot readLatest();
        void clear();
    }
    static final class Snapshot {
        final CharSequence label,text;
        final long timestamp;
        Snapshot(CharSequence label,CharSequence text,long timestamp){
            this.label=label;this.text=text;this.timestamp=timestamp;
        }
    }
    /** True retires the lease; false preserves it for a foreground retry. */
    boolean clearOwned(Clipboard clipboard){
        try{
            Snapshot current=clipboard.read();
            if(current==null)return false;
            if(!matchingTag(current.label)||!matchingCode(current.text))return true;
            Snapshot latest=clipboard.readLatest();
            if(latest==null)return false;
            // A copier can keep the same label while replacing the payload.
            // Android has no atomic compare-and-clear; match the complete available snapshot again.
            if(latest.timestamp==current.timestamp&&matchingTag(latest.label)&&matchingCode(latest.text))
                clipboard.clear();
            return true;
        }catch(RuntimeException transientAccess){return false;}
    }
    private static byte[] digest(String code){
        try{return MessageDigest.getInstance("SHA-256").digest(code.getBytes(StandardCharsets.US_ASCII));}
        catch(NoSuchAlgorithmException e){throw new AssertionError(e);}
    }
}
