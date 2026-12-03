package com.gba2apk.game;
final class PackedWordProbe {
    public static void main(String[] args){
        if(NativeGnuCrtWords.word0(0)!=0x03ff0000||NativeGnuCrtWords.word0(1)!=0x001e3c3c)
            throw new AssertionError("wrong packed record defaults");
        for(int i:new int[]{-1,2,Integer.MAX_VALUE}){
            try{
                NativeGnuCrtWords.word0(i);
                throw new AssertionError("word outside record was retained");
            }catch(IllegalStateException e){
                if(!e.getMessage().contains("fuera de rango"))throw e;
            }
        }
    }
}
