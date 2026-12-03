package com.gba2apk.game;
import java.util.Arrays;
import java.util.TreeMap;
final class Probe {
    static int x(int[] p,int y){
        int result=-1;
        for(int x=0;x<240;x++)if((p[y*240+x]&0xffffff)==0xffffff){
            if(result!=-1)throw new AssertionError("more than one bright position");
            result=x;
        }
        return result;
    }
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE||!Program.ROM_SHA256.equals("4c27a5091974980b73128bbe5ba86c99ab6779b649352e5973363e0b17dcf304"))throw new AssertionError();
        int[] first=null;
        for(int policy=-1;policy<2;policy++){
            Game g=new Game(new byte[0]);
            if(policy>=0)g.enableTestAffine(policy==1);
            for(int f=0;f<12;f++)g.stepFrame(700000);
            int[] p=g.pixels();
            TreeMap<Integer,Integer> counts=new TreeMap<>();
            for(int y=0;y<160;y++)counts.merge(x(p,y),1,Integer::sum);
            System.out.printf("policy %d row0=%d lower=%s beats=%d completion=%d visibleEntryX=%d%n",policy,x(p,0),counts,
                g.testWrites,g.testCompletions,g.testEntryX);
            if(policy<0){
                if(counts.size()!=1||!Integer.valueOf(160).equals(counts.get(0))||g.testWrites!=0)
                    throw new AssertionError("unexpected legacy fallback");
            }else if(x(p,0)!=0||counts.size()!=2||!Integer.valueOf(159).equals(counts.get(129))||
                    g.testCompletions!=1760||g.testWrites!=422400||g.testEntryX!=110*256)
                throw new AssertionError("unexpected experimental pilot");
            if(policy==0)first=p;
            if(policy==1){
                if(!Arrays.equals(first,p))throw new AssertionError("tie policies diverged");
                System.out.println("F12 tie-policy frames identical");
            }
        }
    }
}
