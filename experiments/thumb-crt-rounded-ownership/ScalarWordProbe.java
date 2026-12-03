package com.gba2apk.game;
public final class ScalarWordProbe {
    public static void main(String[] args){
        if(NativeGnuCrtWords.word0(0)!=Integer.parseInt(args[0]))
            throw new AssertionError("wrong initial mutable gain");
        for(int bad:new int[]{-1,1,Integer.MAX_VALUE}){
            try{
                NativeGnuCrtWords.word0(bad);
                throw new AssertionError("out-of-lane word admitted");
            }catch(IllegalStateException expected){
                if(!expected.getMessage().contains("fuera de rango"))throw expected;
            }
        }
    }
}
