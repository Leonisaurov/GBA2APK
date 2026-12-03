package com.gba2apk.game;
public final class MatrixCopyProbe {
    public static void main(String[] args) {
        Game game=new Game(new byte[0]);
        game.stepLogicFrame(300000);
        int[] words={17,47,105,-32};
        if(args.length!=1||(!args[0].equals("copy")&&!args[0].equals("branch")))throw new IllegalArgumentException();
        if(args[0].equals("branch"))for(int i=0;i<words.length;i++)
            words[i]=(words[i]&1)!=0?words[i]^85:words[i]>>2;
        if(game.rw(0x02000204)!=0x074a516d)throw new AssertionError("completion mark");
        int expected=0;
        for(int i=0;i<words.length;i++){
            int got=game.rw(0x02000100+4*i);
            if(got!=words[i])throw new AssertionError("copy word "+i+": "+got);
            expected^=words[i];
        }
        if(game.rw(0x02000200)!=expected)throw new AssertionError("return value");
        System.out.println("PASS: four result words and return value, no runtime ROM");
    }
}
