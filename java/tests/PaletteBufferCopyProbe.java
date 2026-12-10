package com.gba2apk.game;
public final class PaletteBufferCopyProbe {
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("necesita modo sin ROM");
        int[] v=new int[args.length];
        for(int i=0;i<v.length;i++)v[i]=Integer.parseInt(args[i]);
        int len=v.length-10;
        for(int index:new int[]{0,9,512-len}){
            Game g=new Game(new byte[0]);g.R[3]=index;
            for(int k=0;k<2;k++)g.wh(v[k]+2*index-2,0x2f34);
            g.stepFrame(700000);
            if(g.R[7]!=0x67||g.R[1]!=v[1]+index*2||g.R[2]!=len)
                throw new AssertionError("alteró ABI CpuSet");
            for(int k=0;k<2;k++){
                for(int i=0;i<len;i++)if(g.rh(v[k]+2*(index+i))!=v[i+8])
                    throw new AssertionError("paleta reconstruida distinta");
                if(g.rh(v[k]+index*2-2)!=0x2f34)throw new AssertionError("escritura fuera de rango");
            }
        }
        Game g=new Game(new byte[0]);int[] r=g.R;
        r[0]=r[6]=v[2];r[1]=v[0]+2;r[2]=r[5]=len;r[4]=2;
        if(NativePaletteBufferCopy.transfer0(g))throw new AssertionError("llamador ajeno");
        r[14]=v[3];r[2]--;r[5]--;
        if(NativePaletteBufferCopy.transfer0(g))throw new AssertionError("tamaño distinto");
        g=new Game(new byte[0]);g.R[3]=513-len;
        try{g.stepFrame(700000);throw new AssertionError("transferencia fuera de búfer");}
        catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        for(int i=0;i<len;i++)
            if(NativePaletteBufferCopy.peek0(g,v[2]+2*i,v[2],v[0]+200,v[1]+200)!=v[i+8])
                throw new AssertionError("filtered RGB15 read");
        for(int[] bad:new int[][]{{v[2]+1,v[0],v[1]},{v[2]+2*len,v[0],v[1]},
                {v[2],v[0]+1024,v[1]+1024},{v[2],v[0],v[1]+2}}){
            try{NativePaletteBufferCopy.peek0(g,bad[0],v[2],bad[1],bad[2]);throw new AssertionError("unguarded palette");}
            catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        }
        for(int i=0;i<5;i++)if(NativePaletteBufferCopy.fadeColor(g,v[4]+i*32)!=(i*67+15*17+v[5]*23))
            throw new AssertionError("wrong fade color");
        try{NativePaletteBufferCopy.fadeColor(g,v[4]+2);throw new AssertionError("unproven fade color");}
        catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        for(int row=0;row<v[7];row+=32)for(int i=0;i<16;i++){
            int index=row/2+i;
            int expected=index>=32?0:(index*537+v[5]*511)&32767;
            if(NativePaletteBufferCopy.unrolledColor(g,v[6]+row+2*i,0x05000000,v[6],row,v[7])!=expected)
                throw new AssertionError("wrong unrolled color");
        }
        for(int[] bad:new int[][]{{v[6]+v[7],0x05000000,v[6],v[7],v[7]},
                {v[6]+1,0x05000000,v[6],0,v[7]}, {v[6],0x04000000,v[6],0,v[7]},
                {v[6],0x05000000,v[6],0,v[7]+32}, {v[6]+32,0x05000000,v[6],0,v[7]}}){
            try{NativePaletteBufferCopy.unrolledColor(g,bad[0],bad[1],bad[2],bad[3],bad[4]);
                throw new AssertionError("unproven unrolled read");}
            catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        }
        for(int index:new int[]{0,15}){
            Game slot=new Game(new byte[0]);
            int[] regs=slot.R;
            regs[0]=v[v.length-2];regs[14]=v[v.length-1];regs[5]=index;regs[2]=0x04000008;
            regs[1]=v[0]+512+32*index;
            int dst=regs[1];
            slot.wh(dst-2,0x6543);slot.wh(dst+32,0x4567);slot.wh(dst+1024,0x3210);
            if(!NativePaletteBufferCopy.transfer0(slot))throw new AssertionError("allocated OBJ slot rejected");
            for(int color=0;color<16;color++)
                if(slot.rh(dst+2*color)!=((129*color+40+v[5])&32767))throw new AssertionError("wrong OBJ color");
            if(slot.rh(dst-2)!=0x6543||slot.rh(dst+32)!=0x4567||slot.rh(dst+1024)!=0x3210)
                throw new AssertionError("OBJ slot wrote its guard or mirror");
            regs[1]=dst+2;
            if(NativePaletteBufferCopy.transfer0(slot))throw new AssertionError("misaligned allocated slot");
            regs[1]=dst;regs[2]=0x04000009;
            if(NativePaletteBufferCopy.transfer0(slot))throw new AssertionError("incorrect allocated count");
            regs[2]=0x04000008;regs[5]=16;regs[1]=v[0]+1024;
            if(NativePaletteBufferCopy.transfer0(slot))throw new AssertionError("out-of-range OBJ slot");
        }
        System.out.println("PASS RGB15 copies, allocated OBJ slots, movable fade palette, ABI and bounds");
    }
}
