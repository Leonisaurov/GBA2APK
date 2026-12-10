package com.gitsnup.mgbaandroid;

import com.gba2apk.coop.CoopProfile.VerifiedCoopProfile;

/**
 * Narrow seam between the Activity UI and negotiated, exact-profile chat.
 * The existing v4 backend does not provide this capability. Keep it disabled
 * here until the distinct approved profile + transport implement the contract.
 */
final class DirectChatEndpoints {
    static boolean profileSupportsChat(VerifiedCoopProfile profile){return false;}
    static DirectCoopSession pair(DirectCoopLanTls.Authenticated proof,VerifiedCoopProfile profile,boolean optIn)throws Exception{
        return DirectCoopSession.fromLan(proof,profile);
    }
    static boolean negotiated(DirectCoopSession session){return false;}
    static void optIn(DirectCoopOwner owner,boolean enabled){}
    static String poll(DirectCoopOwner owner){return null;}
    private DirectChatEndpoints(){}
}
