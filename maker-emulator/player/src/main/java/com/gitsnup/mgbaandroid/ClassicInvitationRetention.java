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
        CharSequence currentLabel();
        void clear();
    }
    static final class Snapshot {
        final CharSequence label,text;
        Snapshot(CharSequence label,CharSequence text){this.label=label;this.text=text;}
    }
    /** True retires the lease; false preserves it for a foreground retry. */
    boolean clearOwned(Clipboard clipboard){
        try{
            Snapshot current=clipboard.read();
            if(current==null)return false;
            if(!matchingTag(current.label)||!matchingCode(current.text))return true;
            CharSequence latest=clipboard.currentLabel();
            if(latest==null)return false;
            if(matchingTag(latest))clipboard.clear();
            return true;
        }catch(RuntimeException transientAccess){return false;}
    }
    private static byte[] digest(String code){
        try{return MessageDigest.getInstance("SHA-256").digest(code.getBytes(StandardCharsets.US_ASCII));}
        catch(NoSuchAlgorithmException e){throw new AssertionError(e);}
    }
}
