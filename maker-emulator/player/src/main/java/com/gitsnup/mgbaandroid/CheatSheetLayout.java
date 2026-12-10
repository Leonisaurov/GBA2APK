package com.gitsnup.mgbaandroid;

final class CheatSheetLayout {
    private CheatSheetLayout(){}
    static boolean compactWhileTyping(int heightDp,boolean filtering,boolean focused){
        // Four normal control rows can take 192 dp before any list content.
        // Reserve at least one 48 dp result row rather than waiting for zero.
        return heightDp>0&&heightDp<240&&filtering&&focused;
    }
    static int[] occupied(String[] names){
        int count=0;
        for(String name:names)if(name!=null&&!name.isEmpty())count++;
        int[] ids=new int[count];
        for(int i=0,j=0;i<names.length;i++)if(names[i]!=null&&!names[i].isEmpty())ids[j++]=i;
        return ids;
    }
    static int firstFree(String[] names,boolean[] enabled){
        for(int i=0;i<names.length;i++)if(!enabled[i]&&(names[i]==null||names[i].isEmpty()))return i;
        return -1;
    }
}
