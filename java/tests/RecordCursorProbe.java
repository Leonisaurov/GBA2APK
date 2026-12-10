package com.gba2apk.game;

public final class RecordCursorProbe {
    public static void main(String[] args) {
        int[] a=new int[args.length];
        for(int i=0;i<a.length;i++)a[i]=Integer.parseUnsignedInt(args[i],16);
        int start=0x08000000+a[0], end=0x08000000+a[1],table=0x08000000+a[2],
            count=a[3], cursor=a[4],left=a[5],width=a[6],sum=a[7];
        if(!Program.NO_CARTRIDGE)throw new AssertionError("se requiere Java sin ROM");
        Game g=new Game(new byte[0]);
        g.stepFrame(700000);
        if(g.pc()!=end||g.R[4]!=sum||g.R[cursor]!=table+4+4*width*count||g.R[left]!=0)
            throw new AssertionError("checksum, cursor, contador o flujo incorrecto");
        for(int t=0;t<4;t++){
            Game bad=new Game(new byte[0]);
            bad.R[cursor]=t==0?table+8:t==3?table+4+4*width*count:table+4;
            bad.R[left]=t==1?count+1:t==2?-1:t==3?0:count;
            try {
                if(Program.run(bad,a.length>8?0x08000000+a[8]:start+16)==0)throw new AssertionError("bloque de registros no compilado");
                throw new AssertionError("se aceptó el cursor incorrecto");
            } catch(IllegalStateException e){
                if(!e.getMessage().contains("cursor fuera"))throw e;
            }
        }
    }
}
