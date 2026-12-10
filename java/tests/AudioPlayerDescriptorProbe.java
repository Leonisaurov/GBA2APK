package com.gba2apk.game;

public final class AudioPlayerDescriptorProbe {
    private static void rejects(Runnable read){
        try {read.run();}catch(IllegalStateException e){
            if(e.getMessage().contains("cartucho no traducida"))return;
            throw e;
        }
        throw new AssertionError("lectura fuera del alcance");
    }
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("necesita salida sin ROM");
        int[] v=new int[args.length];
        for(int i=0;i<v.length;i++)v[i]=Integer.parseInt(args[i]);
        Game g=new Game(new byte[0]);g.ww(v[0],v[1]);g.ww(v[1],v[2]);
        for(int i=0;i<v[5];i++){
            int k=6+4*i,track=v[k+1];
            for(int t=0;t<v[k+2];t++){g.wb(track+80*t,7);g.wb(track+80*t+1,0x54);}
            g.wb(track+v[k+2]*80,0x71);
        }
        g.stepFrame(700000);
        if(g.R[7]!=0x4c||g.rw(v[1])!=v[2])throw new AssertionError("no terminó el inicializador");
        for(int i=0;i<v[5];i++){
            int k=6+4*i,player=v[k],track=v[k+1],n=v[k+2],priority=v[k+3];
            if(g.rw(player+44)!=track||g.rb(player+8)!=n||g.rb(player+11)!=priority||g.rw(player+24)!=v[3])
                throw new AssertionError("descriptor incorrecto "+i);
            for(int t=0;t<n;t++)if(g.rb(track+80*t)!=0||g.rb(track+80*t+1)!=0x54)
                throw new AssertionError("pista fuera de convenio "+t);
            if(g.rb(track+80*n)!=0x71)throw new AssertionError("escritura fuera de pista");
        }
        rejects(()->g.rw(v[4]));
        rejects(()->NativeAudioPlayerDescriptors.player0(g,v[4]+4,v[5]));
        rejects(()->NativeAudioPlayerDescriptors.track0(g,v[4]+12,v[5]));
        rejects(()->NativeAudioPlayerDescriptors.number0(g,v[4],v[5]-1));
        rejects(()->NativeAudioPlayerDescriptors.priority0(g,v[4],0));
        int main=v[v.length-2],callbacks=v[v.length-1];
        if(g.rw(v[1]+32)!=main)throw new AssertionError("no publicó callback del reproductor");
        g.CPSR|=Game.CPSR_T;
        for(int i=0;i<12;i++){
            int entry=callbacks+32*i;
            g.R[14]=0x08000221;g.R[15]=entry&~1;
            if(Program.run(g,entry)==0||g.R[7]!=0x70+i)throw new AssertionError("callback de mezclador no traducido");
        }
        System.out.println("PASS ROM-free audio descriptors, initialized tracks and discovered mixer callbacks");
    }
}
