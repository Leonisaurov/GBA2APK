package com.gitsnup.mgbaandroid;

final class ClassicInvitationRetentionTest {
    private static void check(boolean pass){if(!pass)throw new AssertionError();}
    public static void main(String[] args){
        String first="CB1.ABC.DEF", second="CB1.ABC.XYZ";
        ClassicInvitationRetention copy=new ClassicInvitationRetention("tag-a",first);
        check(copy.matchingTag("tag-a")&&copy.matchingCode(first));
        check(!copy.matchingTag("tag-b")); // new unrelated clipboard value
        check(!copy.matchingTag(null));    // background clipboard access denied
        check(!copy.matchingCode(second)); // rewritten value under stale matching tag
        check(!copy.matchingCode(null));
        ClassicInvitationRetention copiedAgain=new ClassicInvitationRetention("tag-b",first);
        check(!copiedAgain.matchingTag("tag-a")&&copiedAgain.matchingCode(first));
        System.out.println("PASS cleanup may only clear the exact invitation with its current clipboard lease");
    }
}
