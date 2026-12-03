package com.gba2apk.game;
final class WorldLayoutProbe {
    private static void eq(int actual,int expected){
        if(actual!=expected)throw new AssertionError(actual+" != "+expected);
    }
    private static void rejects(Runnable f){
        try{f.run();throw new AssertionError("unproved read was accepted");}
        catch(IllegalStateException e){if(!e.getMessage().contains("unexpected cartridge"))throw e;}
    }
    public static void main(String[] args){
        Game g=new Game();int[] x=new int[args.length];
        for(int i=0;i<x.length;i++)x[i]=Integer.parseInt(args[i]);
        int legacyEnd=x.length-4;
        int table=x[0],group=x[1],header=x[2],layout=x[6],grid=x[7],events=x[8],trigger=x[9],keys=x[11],position=x[12],base=x[13];
        eq(NativeWorldLayout.group0(g,table),group);
        eq(NativeWorldLayout.group0(g,table+4),group+4*x[4]);
        eq(NativeWorldLayout.header0(g,group+4*(x[4]-1),group),header+28*(x[4]-1));
        rejects(()->NativeWorldLayout.header0(g,group+4*x[4],group));
        rejects(()->NativeWorldLayout.group0(g,table+1));
        eq(NativeWorldLayout.field0(g,header),layout);
        eq(NativeWorldLayout.field0(g,header+28*(x[3]-1)+4),events);
        eq(NativeWorldLayout.fieldByte0(g,header+23),3);
        eq(NativeWorldLayout.fieldHalf0(g,header+18),1);
        rejects(()->NativeWorldLayout.fieldHalf0(g,header+19));
        rejects(()->NativeWorldLayout.field0(g,header+28*x[3]));
        eq(NativeWorldLayout.layout0(g,x[5]+4,x[5]),0);
        eq(NativeWorldLayout.eventCount0(g,events,0),3);
        int obj=x[legacyEnd-3],bg=x[legacyEnd-2],co=x[legacyEnd-1];
        eq(NativeWorldLayout.eventPointer0(g,events,0),obj);
        for(int i=0;i<3;i++){
            int row=obj+24*i;
            eq(NativeWorldLayout.objectByte0(g,row,2),i==1?0:255-i);
            eq(NativeWorldLayout.objectByte0(g,row,8),0x14+i);
            eq(NativeWorldLayout.objectByte0(g,row,12),0x31+i);
            eq(NativeWorldLayout.objectByte0(g,row,14),0x72+i);
        }
        rejects(()->NativeWorldLayout.objectByte0(g,obj+72,2));
        rejects(()->NativeWorldLayout.objectByte0(g,obj+1,2));
        rejects(()->NativeWorldLayout.objectByte0(g,obj,3));
        int save=0x02004000,arenaOffset=x[3]==5?0x8e0:0x0600,addr=obj+24,dst=save+arenaOffset+24;
        g.R[9]=1;g.R[8]=1;g.R[0]=addr;g.R[1]=dst;
        if(!NativeWorldLayout.objectBurst0(g,events,save,arenaOffset,false))throw new AssertionError("first burst");
        eq(g.R[0],addr+12);eq(g.R[1],dst);
        eq(g.R[2],0x1805);eq(g.R[5],0x0021fff5);eq(g.R[6],0x00c70615);
        g.R[1]+=12;
        if(!NativeWorldLayout.objectBurst0(g,events,save,arenaOffset,true))throw new AssertionError("tail burst");
        eq(g.R[0],addr+24);eq(g.R[1],dst+12);
        eq(g.R[3],0x00730032);eq(g.R[4],x[10]);eq(g.R[5],0x291);
        for(int[] bad:new int[][]{
            {events+4,save,arenaOffset,1,1,addr,dst},{events,save,arenaOffset,1,1,addr+1,dst},
            {events,save,arenaOffset,1,1,addr,dst+4},{events,save,arenaOffset,3,1,addr,dst},
            {events,save,arenaOffset,0,0,obj,save+arenaOffset},{events,save,arenaOffset,1,2,addr,dst},
            {events,0x0203fff0,arenaOffset,1,1,addr,dst},{events,0x06000000,arenaOffset,1,1,addr,dst},
            {events,save,arenaOffset,Integer.MAX_VALUE,Integer.MAX_VALUE,addr,dst},
            {events,save,arenaOffset,1,1,addr+12,dst}}){
            g.R[9]=bad[3];g.R[8]=bad[4];g.R[0]=bad[5];g.R[1]=bad[6];
            final int[] before=g.R.clone();
            if(NativeWorldLayout.objectBurst0(g,bad[0],bad[1],bad[2],false)||
                !java.util.Arrays.equals(before,g.R))throw new AssertionError("unproved burst mutated registers");
        }

        eq(NativeWorldLayout.eventPointer0(g,events,3),bg);
        eq(NativeWorldLayout.eventCount0(g,events,3),2);
        eq((short)NativeWorldLayout.background0(g,bg,2),-8);
        eq(NativeWorldLayout.background0(g,bg+2,2),10);
        eq(NativeWorldLayout.background0(g,bg+4,1),2);
        eq(NativeWorldLayout.background0(g,bg+5,1),1);
        eq(NativeWorldLayout.background0(g,bg+8,4),x[10]);
        eq(NativeWorldLayout.background0(g,bg+12+8,4),0x81305280);
        rejects(()->NativeWorldLayout.background0(g,bg+1,2));
        rejects(()->NativeWorldLayout.background0(g,bg+24,1));
        eq(NativeWorldLayout.eventPointer0(g,events,2),co);
        eq(NativeWorldLayout.eventCount0(g,events,2),2);
        eq((short)NativeWorldLayout.coordEvent0(g,co,2),-12);
        eq(NativeWorldLayout.coordEvent0(g,co+4,1),3);
        eq(NativeWorldLayout.coordEvent0(g,co+6,2),0x4150);
        eq(NativeWorldLayout.coordEvent0(g,co+8,1),0x43);
        eq(NativeWorldLayout.coordEvent0(g,co+12,4),x[10]);
        eq(NativeWorldLayout.coordEvent0(g,co+16+6,1),0x12);
        eq(NativeWorldLayout.coordEvent0(g,co+16+12,4),0);
        rejects(()->NativeWorldLayout.coordEvent0(g,co+5,1));
        rejects(()->NativeWorldLayout.coordEvent0(g,co+8,4));
        rejects(()->NativeWorldLayout.eventCount0(g,events,4));
        int warp=x[legacyEnd-6];
        eq(NativeWorldLayout.eventPointer0(g,events,1),warp);
        eq((short)NativeWorldLayout.warp0(g,warp,2),x[legacyEnd-5]);
        eq((short)NativeWorldLayout.warp0(g,warp+2,2),x[legacyEnd-4]);
        eq(NativeWorldLayout.warp0(g,warp+4,1),4);
        eq(NativeWorldLayout.warp0(g,warp+5,1),2);
        eq((byte)NativeWorldLayout.warp0(g,warp+6,1),-2);
        eq((byte)NativeWorldLayout.warp0(g,warp+7,1),-127);
        rejects(()->NativeWorldLayout.warp0(g,warp+1,2));
        rejects(()->NativeWorldLayout.warp0(g,warp+8,1));
        eq(NativeWorldLayout.trigger0(g,trigger),2);
        int target=0;
        for(int i=0;i<4;i++)target|=NativeWorldLayout.trigger0(g,trigger+i+1)<<(8*i);
        eq(target,x[10]);
        eq(NativeWorldLayout.trigger0(g,trigger+10),0);
        rejects(()->NativeWorldLayout.trigger0(g,trigger+11));
        for(int i=0;i<x[19];i++){
            int a=x[18]+8*i,v=0;
            eq(NativeWorldLayout.predicate0(g,a),0x32+i);
            eq(NativeWorldLayout.predicate0(g,a+1),0x40);
            eq(NativeWorldLayout.predicate0(g,a+2),7*i);
            eq(NativeWorldLayout.predicate0(g,a+3),0);
            for(int j=0;j<4;j++)v|=NativeWorldLayout.predicate0(g,a+4+j)<<(8*j);
            eq(v,x[20]+8*i);
        }
        int end=x[18]+8*x[19];
        eq(NativeWorldLayout.predicate0(g,end),0);
        eq(NativeWorldLayout.predicate0(g,end+1),0);
        rejects(()->NativeWorldLayout.predicate0(g,end+2));
        rejects(()->NativeWorldLayout.predicate0(g,x[18]-1));
        for(int i=0;i<x[22];i++){
            eq(NativeWorldLayout.routePair0(g,x[21]+x[24]*i,x[21],false),i%x[23]);
            eq(NativeWorldLayout.routePair0(g,x[21]+x[24]*i,x[21],true),i%2);
        }
        rejects(()->NativeWorldLayout.routePair0(g,x[21]+x[24]*x[22],x[21],false));
        rejects(()->NativeWorldLayout.routePair0(g,x[21]+2,x[21],true));
        if(x[24]==8)rejects(()->NativeWorldLayout.routePair0(g,x[21]+4,x[21],false));
        int pair=x[legacyEnd-8],pairCount=x[legacyEnd-7];
        for(int i=0;i<pairCount;i++){
            int row=pair+8*i;
            eq(NativeWorldLayout.transitionPair0(g,row,pair,i,0),i%x[23]);
            eq(NativeWorldLayout.transitionPair0(g,row,pair,i,2),i%2);
            eq(NativeWorldLayout.transitionPair0(g,row,pair,i,4),(i+1)%x[23]);
            eq(NativeWorldLayout.transitionPair0(g,row,pair,i,6),(i+1)%2);
        }
        rejects(()->NativeWorldLayout.transitionPair0(g,pair+8,pair,0,4));
        rejects(()->NativeWorldLayout.transitionPair0(g,pair+8*pairCount,pair,pairCount,4));
        rejects(()->NativeWorldLayout.transitionPair0(g,pair-8,pair,-1,0));
        rejects(()->NativeWorldLayout.transitionPair0(g,pair,pair,0,1));
        rejects(()->NativeWorldLayout.transitionPair0(g,pair,pair,0,8));
        rejects(()->NativeWorldLayout.transitionPair0(g,pair,pair+2,0,4));
        for(int i=0;i<x[23];i++){
            int a=x[25]+3*i;
            eq(NativeWorldLayout.mapRange0(g,a,x[25]),i);
            eq(NativeWorldLayout.mapRange0(g,a+1,x[25]),0);
            eq(NativeWorldLayout.mapRange0(g,a+2,x[25]),x[26+i]);
        }
        rejects(()->NativeWorldLayout.mapRange0(g,x[25]+3*x[23],x[25]));



        eq(NativeWorldLayout.resourceKey0(g,keys+1,keys),1);
        rejects(()->NativeWorldLayout.resourceKey0(g,keys+4,keys));
        eq(NativeWorldLayout.position0(g,position,4,position),4);
        rejects(()->NativeWorldLayout.position0(g,position+2,4,position));
        eq(NativeWorldLayout.layoutInfo0(g,layout,16,4),x[14]);
        eq(NativeWorldLayout.layoutInfo0(g,layout,24,1),2);
        eq(NativeWorldLayout.layoutInfo0(g,layout,25,1),1);
        int border=NativeWorldLayout.layoutInfo0(g,layout,8,4);
        eq(NativeWorldLayout.border0(g,border),0x1122);
        eq(NativeWorldLayout.border0(g,border+2),0x3344);
        rejects(()->NativeWorldLayout.border0(g,border+4));
        rejects(()->NativeWorldLayout.layoutInfo0(g,layout,26,1));
        eq(NativeWorldLayout.geometry0(g,layout,0,false),4);
        eq(NativeWorldLayout.geometry0(g,layout,4,true),6);
        eq(NativeWorldLayout.geometry0(g,layout,12,false),grid);
        g.allowed=base;g.R[1]=g.R[4]=base;g.R[2]=g.R[8]=4;g.R[9]=38;
        for(int y=0;y<6;y++){
            g.R[0]=g.R[7]=grid+8*y;
            if(!NativeWorldLayout.gridRow0(g,base))throw new AssertionError("recognized row denied");
            for(int j=0;j<4;j++)eq(g.memory[j],0x1400+2*y+j/2);
        }
        g.R[0]=g.R[7]=grid+2;
        if(NativeWorldLayout.gridRow0(g,base))throw new AssertionError("unaligned grid row");
        g.R[0]=g.R[7]=grid;g.R[9]++;
        if(NativeWorldLayout.gridRow0(g,base))throw new AssertionError("invalid stride");
        eq(NativeWorldLayout.tileset0(g,layout,false),x[14]);
        eq(NativeWorldLayout.tileset0(g,layout,true),x[15]);
        int animOwner=x[26+x[23]];
        eq(NativeWorldLayout.tilesetAnimation0(g,animOwner),x[27+x[23]]);
        eq(NativeWorldLayout.tilesetAnimation0(g,animOwner==x[14]?x[15]:x[14]),0);
        int section=x[28+x[23]],sections=x[29+x[23]];
        for(int i=0;i<sections;i++){
            eq(NativeWorldLayout.sectionField0(g,section+16*i,section,0),12+i);
            eq(NativeWorldLayout.sectionField0(g,section+16*i,section,1),i&1);
            eq(NativeWorldLayout.sectionField0(g,section+16*i,section,2),0x8a0+i);
            eq(NativeWorldLayout.sectionField0(g,section+16*i,section,4),x[30+x[23]]);
        }
        rejects(()->NativeWorldLayout.sectionField0(g,section+16*sections,section,0));


        int cells=NativeWorldLayout.metatileBase0(g,x[15]);
        for(int i=0;i<16;i++)eq(NativeWorldLayout.metatileCell0(g,cells+i*2),0xc800|i);
        rejects(()->NativeWorldLayout.metatileCell0(g,cells+1));
        rejects(()->NativeWorldLayout.metatileCell0(g,cells+32));

        eq(NativeWorldLayout.attributes0(g,x[15]),x[17]);
        eq(NativeWorldLayout.tileAttribute0(g,x[16]+4,layout,false),0x21e001);
        eq(NativeWorldLayout.tileAttribute0(g,x[17]+4,layout,true),0x21e041);
        rejects(()->NativeWorldLayout.tileAttribute0(g,x[17]+4,layout,false));
        rejects(()->NativeWorldLayout.tileAttribute0(g,x[17]+8,layout,true));
        int connection=x[legacyEnd],connectionRows=x[legacyEnd+1];
        eq(NativeWorldLayout.connectionMeta0(g,connection,0),2);
        eq(NativeWorldLayout.connectionMeta0(g,connection,1),connectionRows);
        eq(g.cartAddr,connection+4);eq(g.cartWidth,4);
        eq(NativeWorldLayout.connectionOffset0(g,connectionRows),-1234567);
        eq(g.cartAddr,connectionRows+4);eq(g.cartWidth,4);
        eq(NativeWorldLayout.connectionOffset0(g,connectionRows+12),0x1234567);
        eq(NativeWorldLayout.connectionByte0(g,connectionRows,0),1);
        eq(NativeWorldLayout.connectionByte0(g,connectionRows+12,0),4);
        eq(NativeWorldLayout.connectionByte0(g,connectionRows,8),1);
        eq(NativeWorldLayout.connectionByte0(g,connectionRows,9),1);
        eq(NativeWorldLayout.connectionByte0(g,connectionRows+12,9),0);
        eq(g.cartAddr,connectionRows+21);eq(g.cartWidth,1);
        rejects(()->NativeWorldLayout.connectionMeta0(g,connection+4,0));
        rejects(()->NativeWorldLayout.connectionMeta0(g,connection,2));
        rejects(()->NativeWorldLayout.connectionOffset0(g,connectionRows+4));
        rejects(()->NativeWorldLayout.connectionByte0(g,connectionRows,10));
        int targetHeader=header+28*x[4];
        eq(NativeWorldLayout.connectionLayout0(g,targetHeader),layout);
        eq(g.cartAddr,targetHeader);eq(g.cartWidth,4);
        eq(NativeWorldLayout.connectionGeometry0(g,layout,0),4);
        eq(NativeWorldLayout.connectionGeometry0(g,layout,4),6);
        eq(g.cartAddr,layout+4);eq(g.cartWidth,4);
        rejects(()->NativeWorldLayout.connectionLayout0(g,header));
        rejects(()->NativeWorldLayout.connectionLayout0(g,targetHeader+4));
        rejects(()->NativeWorldLayout.connectionGeometry0(g,layout,8));
        rejects(()->NativeWorldLayout.connectionGeometry0(g,layout+4,0));
        eq(NativeWorldLayout.connectionGeometry0(g,layout,12),grid);
        eq(g.cartAddr,layout+12);eq(g.cartWidth,4);
        eq(g.cartReads,13);
        eq(NativeWorldLayout.currentConnectionGeometry0(g,layout,4,true),6);
        eq(g.cartAddr,layout+4);eq(g.cartWidth,4);
        eq(NativeWorldLayout.currentConnectionGeometry0(g,layout,0,true),4);
        eq(g.cartAddr,layout);eq(g.cartWidth,4);
        rejects(()->NativeWorldLayout.currentConnectionGeometry0(g,layout,4,false));
        rejects(()->NativeWorldLayout.currentConnectionGeometry0(g,layout,12,true));
        rejects(()->NativeWorldLayout.currentConnectionGeometry0(g,layout+1,0,true));
        int edge=x[legacyEnd+2],state=x[legacyEnd+3],src=grid+10,neighborDst=base+42;
        g.R[0]=g.R[6]=src;g.R[1]=g.R[5]=neighborDst;g.R[2]=2;g.R[3]=0x1fffff;g.R[4]=2;g.R[7]=4;g.R[13]=0x03007000;g.R[14]=edge;
        g.allowed=neighborDst;g.stackCount=2;g.canvasState=state;g.canvasWidth=20;g.canvasRows=12;g.canvasVertex=base;g.overlay=src+2;
        int[] regs=g.R.clone();
        if(!NativeWorldLayout.neighborGridRow0(g,edge,base,state))throw new AssertionError("proved clipped row denied");
        eq(g.memory[0],0x1402);eq(g.memory[1],0x1413);eq(g.cartAddr,src+2);eq(g.cartWidth,2);
        if(!java.util.Arrays.equals(g.R,regs))throw new AssertionError("register mismatch");
        for(int reg:new int[]{2,3,4,5,6,7,13,14}){
            g.R[reg]^=reg==4?8:1;
            if(NativeWorldLayout.neighborGridRow0(g,edge,base,state))throw new AssertionError("bad register admitted");
            System.arraycopy(regs,0,g.R,0,regs.length);
        }
        g.R[0]=g.R[6]=grid+14;
        if(NativeWorldLayout.neighborGridRow0(g,edge,base,state))throw new AssertionError("source span crosses row");
        System.arraycopy(regs,0,g.R,0,regs.length);
        g.R[1]=g.R[5]=base+38;
        if(NativeWorldLayout.neighborGridRow0(g,edge,base,state))throw new AssertionError("destination span crosses row");
        System.arraycopy(regs,0,g.R,0,regs.length);
        g.canvasVertex=base+2;
        if(NativeWorldLayout.neighborGridRow0(g,edge,base,state))throw new AssertionError("unowned canvas");
        eq(g.cartReads,17);
        System.out.println("PASS generated world catalog, typed record fields, exact tile rows and read guards");
    }
}
