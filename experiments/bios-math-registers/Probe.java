package com.gba2apk.game;
final class MathBiosProbe {
    public static void main(String[] a) {
        if(!Program.NO_CARTRIDGE) throw new AssertionError("expected detached AOT");
        Game g=new Game(new byte[0]);
        final int sink=Integer.decode(a[0]), thumb=Integer.parseInt(a[1]),
            lane=Integer.parseInt(a[2]), test=Integer.parseInt(a[3]);
        try {g.stepLogicFrame(65536);}
        catch(IllegalStateException error) {
            if(test!=3&&g.rw(sink+16)==0x39872ace&&error.getMessage().contains("límite de bloques"))
                {emit(g,sink);return;}
            if(test!=3||!error.getMessage().contains("división BIOS por cero no modelada")
              ||g.R[0]!=(lane==0?-2:0)||g.R[1]!=(lane==0?0:-3)
              ||g.R[2]!=0x517ab122||g.R[3]!=0x1234abcd||g.rw(sink)!=0)
                throw new AssertionError("BIOS refusal already changed guest",error);
            System.out.println("ATOMIC_BIOS_DIVZERO_REFUSAL");
            return;
        }
        if(test==3)throw new AssertionError("large dividend unexpectedly continued");
        emit(g,sink);
    }
    private static void emit(Game g,int sink) {
        for(int i=0;i<120;i++){
            int p=sink+16*i, value=g.rw(p);
            if(value==0x39872ace)return;
            System.out.printf("%08x %08x %08x %08x%n",value,g.rw(p+4),g.rw(p+8),g.rw(p+12));
        }
        throw new AssertionError("result marker missing");
    }
}
