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
    private static byte[] digest(String code){
        try{return MessageDigest.getInstance("SHA-256").digest(code.getBytes(StandardCharsets.US_ASCII));}
        catch(NoSuchAlgorithmException e){throw new AssertionError(e);}
    }
}
