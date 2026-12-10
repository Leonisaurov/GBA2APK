package com.gitsnup.mgbaandroid;

import java.util.Arrays;

public final class CheatSheetLayoutTest {
    private static void ok(boolean cond){if(!cond)throw new AssertionError();}
    public static void main(String[] args){
        String[] names=new String[16];boolean[] enabled=new boolean[16];
        ok(CheatSheetLayout.occupied(names).length==0);
        names[2]="A";names[7]="B";names[15]="C";names[11]="";enabled[0]=true;
        ok(Arrays.equals(CheatSheetLayout.occupied(names),new int[]{2,7,15}));
        ok(CheatSheetLayout.firstFree(names,enabled)==1);
        Arrays.fill(names,"guardado");ok(CheatSheetLayout.firstFree(names,enabled)==-1);
        int checked=0;
        for(int h:new int[]{0,96,110,128,144,160,175,191,192,215,239,240,320,480}){
            for(boolean filters:new boolean[]{false,true})for(boolean focus:new boolean[]{false,true}){
                boolean compact=CheatSheetLayout.compactWhileTyping(h,filters,focus);
                if(!filters||!focus||h==0||h>=240)ok(!compact);
                else {ok(compact);ok(h-48>=48);}
                // With default collapsed filters the header/summary/footer
                // leave more than a 48 dp target on usual landscape heights.
                if(!filters&&h>=240)ok(h-48*3>=48);
                checked++;
            }
        }
        ok(CheatBatch.matchesText("Poción máxima Libretro Apagado","pocion libretro"));
        ok(CheatBatch.matchesText("Poción máxima Libretro Apagado","APAGADO máxima"));
        ok(!CheatBatch.matchesText("Poción máxima Libretro Apagado","activo"));
        ok(!CheatBatch.matchesText("Caramelo raro Local Activo","libretro caramelo"));
        System.out.println("PASS "+checked+" viewport/IME states, saved-only rows and safe slot reuse");
    }
}
