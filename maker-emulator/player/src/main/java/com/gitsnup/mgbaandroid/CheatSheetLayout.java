package com.gitsnup.mgbaandroid;

final class CheatSheetLayout {
    private CheatSheetLayout(){}
    static boolean compactWhileTyping(int heightDp,boolean filtering,boolean focused){
        // 48 dp title + 48 dp filter toggle + 48 dp editor + 48 dp footer
        // leaves no tappable results at short IME heights; show only editor/list.
        return heightDp>0&&heightDp<192&&filtering&&focused;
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
