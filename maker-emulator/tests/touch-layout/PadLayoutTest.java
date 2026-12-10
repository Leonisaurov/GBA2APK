package com.gitsnup.mgbaandroid;

final class PadLayoutTest {
    private static int checks;
    static void check(boolean result){
        if(!result)throw new AssertionError("check "+(checks+1));
        checks++;
    }
    public static void main(String[] args){
        for(int[] rect:new int[][]{{720,400},{400,720},{400,400},{1600,750}}){
            PadSettings prefs=new PadSettings();
            PadLayout layout=new PadLayout(rect[0],rect[1],prefs);
            for(int i=0;i<layout.count();i++){
                check(layout.targetAt(layout.x(i),layout.y(i))==i);
                check(layout.buttonAt(layout.x(i),layout.y(i))==layout.button(i));
                check(!layout.clashes(i));
            }
            float x=layout.padX(),y=layout.padY(),r=layout.padRadius();
            check(layout.targetAt(x,y)==PadSettings.PAD);
            check(layout.buttonAt(x,y)==0);
            check(layout.padDirections(x+r*.58f,y-r*.58f,false)==(InputState.RIGHT|InputState.UP));
            check(layout.padDirections(x-r*.5f,y,false)==InputState.LEFT);
            check(layout.padDirections(x,y+r*.6f,false)==InputState.DOWN);
            check(layout.padDirections(x+3*r,y,false)==0);
            check(layout.padDirections(x+3*r,y,true)==InputState.RIGHT);
            check(layout.padDirections(Float.NaN,y,true)==0);
            layout.move(0,layout.x(1),layout.y(1));
            check(layout.clashes(0));
            layout.move(0,-1,-1);
            check(layout.x(0)==layout.rx(0));
            check(layout.y(0)==layout.ry(0));
            layout.move(PadSettings.PAD,rect[0]+100,rect[1]+100);
            check(Math.abs(layout.padX()+r-rect[0])<.001f);
            check(Math.abs(layout.padY()+r-rect[1])<.001f);
            prefs.stick=true;prefs.theme=3;
            PadSettings now=PadSettings.decode(prefs.encode());
            check(now.encode().equals(prefs.encode()));
            check(now.color(true)!=now.color(false));
            PadSettings draft=now.copy();
            draft.move(0,.33f,.67f);draft.stick=false;draft.theme=1;
            check(!draft.encode().equals(now.encode()));
            check(now.encode().equals(prefs.encode()));
        }
        String base=new PadSettings().encode();
        check(PadSettings.decode(null).encode().equals(base));
        for(String corrupted:new String[]{"2"+base.substring(1),"1;2"+base.substring(3),base+";0",
                                         base.replace(".83","NaN"),base.replace(".83","2.0"),
                                         base.replace(".83","-0.1"),base.replace(".83","Infinity"),
                                         base.replace("1;0;0;","1;0;99;"),base.substring(0,24)})
            check(PadSettings.decode(corrupted).encode().equals(base));
        check(new PadLayout(0,0).targetAt(0,0)==-1);
        System.out.println("PASS "+checks+" touch layout/joystick/persistence checks");
    }
}
