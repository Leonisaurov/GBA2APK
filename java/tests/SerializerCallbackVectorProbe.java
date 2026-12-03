package com.gba2apk.game;
final class SerializerCallbackVectorProbe {
    public static void main(String[] args){
        int index=Integer.parseInt(args[0]),clear=Integer.parseInt(args[1]),cursor=Integer.parseInt(args[2]),
            ret=Integer.parseInt(args[3]),marker=Integer.parseInt(args[4]);
        Game g=new Game(new byte[0]);if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        g.R[0]=index;g.R[1]=0x02006800;g.R[14]=ret|1;
        g.ww(cursor,0x02006e00);g.ww(clear,0xfedcba98);
        g.stepFrame(700000);
        if(g.R[15]!=ret+2||g.R[7]!=0x77||g.R[0]!=marker||g.rw(clear)!=0||g.rw(cursor)!=0x02006e00)
            throw new AssertionError("serializer dispatch, return or write mismatch");
        System.out.println("PASS typed callback vector and ordinary BX, exact Thumb return, JVM zero ROM");
    }
}
