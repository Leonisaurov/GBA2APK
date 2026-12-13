package com.gba2apk.game;
public final class FlashCatalogProbe {
    private static void reject(Runnable probe){
        try{probe.run();}catch(IllegalStateException e){
            if(e.getMessage().contains("cartucho no traducida"))return;
            throw e;
        }
        throw new AssertionError("lectura no declarada");
    }
    public static void main(String[] args){
        int[] v=new int[args.length];
        for(int i=0;i<v.length;i++)v[i]=Integer.parseInt(args[i]);
        Game bus=new Game(new byte[0]);
        for(int region=8;region<=12;region+=2){
            int first=region<<24,last=first+Program.ROM_LENGTH-1;
            reject(()->bus.rb(last));
            // No device is mapped here. Ordinary Game Pak open lanes
            // reflect the aligned halfword address, not writable storage.
            int boundary=last+1;
            int expectedByte=(boundary>>>1>>>((boundary&1)*8))&255;
            if(bus.rb(boundary)!=expectedByte||bus.ldrh(first+0x01fe20fe)!=0x107f)
                throw new AssertionError("bus no mapeado en espejo "+region);
            if(bus.ldrh(first+0x01fe2ffe)!=0x17ff)
                throw new AssertionError("lectura inicial sin accesorio");
            bus.wh(first+0x01fe2ffe,32);
            if(bus.ldrh(first+0x01fe2ffe)!=0x17ff)
                throw new AssertionError("escritura a bus sin accesorio");
        }
        for(int k=10;k<v.length;k+=9){
            Game g=new Game(new byte[0]);
            int id=v[k],desc=v[k+1],table=v[k+2],callback=v[k+3],geom=desc+24;
            g.ww(v[0],id==0?0x7f95:id);g.stepFrame(700000);
            int out=v[1];
            if(g.rw(out)!=(id==0?1:0)||g.rw(out+4)!=v[k+6]||g.rw(out+8)!=v[k+4]||
                g.rw(out+12)!=v[k+5]||g.R[7]!=v[k+7])
                throw new AssertionError("selección Flash, geometría o callback incorrecto "+id);
            for(int field=0;field<5;field++)if(g.rw(v[3+field])!=callback)throw new AssertionError("callback "+field);
            if(g.rw(v[8])!=table||g.rw(v[9])!=geom||
                NativeFlashCatalog.timer0(g,table+18,2)!=v[k+8])
                throw new AssertionError("puertos o reloj");
            reject(()->g.rw(v[2]));
            reject(()->NativeFlashCatalog.timer0(g,table+24,0));
            reject(()->NativeFlashCatalog.field0(g,geom,12,4,geom+12));
            g.ww(v[9],0);
            reject(()->NativeFlashCatalog.field0(g,geom,0,4,geom));
        }
        System.out.println("PASS exact Flash ID/default, ROM-free callbacks, geometry and timer scope");
    }
}
