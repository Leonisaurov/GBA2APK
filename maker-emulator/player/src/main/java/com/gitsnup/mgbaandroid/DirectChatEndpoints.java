package com.gitsnup.mgbaandroid;

import com.gba2apk.coop.CoopProfile.VerifiedCoopProfile;

/** The UI can read only validated owner notices from a negotiated signed chat profile. */
final class DirectChatEndpoints {
    static boolean profileSupportsChat(VerifiedCoopProfile profile){
        return profile!=null&&profile.chatCapable();
    }
    static DirectCoopSession pair(DirectCoopLanTls.Authenticated proof,VerifiedCoopProfile profile,boolean optIn)throws Exception{
        return DirectCoopSession.fromLan(proof,profile,optIn);
    }
    static boolean negotiated(DirectCoopSession session){return session!=null&&session.chatCapable();}
    static DirectCoopChat.Receipt poll(DirectCoopOwner owner){return owner==null?null:owner.pollChatNotice();}
    private DirectChatEndpoints(){}
}
