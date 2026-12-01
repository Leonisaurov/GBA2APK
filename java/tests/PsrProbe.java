package com.gba2apk.game;
import java.nio.file.Files;
import java.nio.file.Paths;

public final class PsrProbe {
    private static final int USR=0x10,SYS=0x1f,FIQ=0x11;
    private static final int[] MODES={USR,FIQ,0x12,0x13,0x17,0x1b,SYS};
    private static void eq(int got,int want,String at){
        if(got!=want)throw new AssertionError(at+": "+Integer.toHexString(got)+" != "+Integer.toHexString(want));
    }
    private static int seed(int mode,int r){
        int bank=mode==USR?SYS:mode;
        return 0x02000000+((r>=13?bank:r>=8&&mode==FIQ?FIQ:0)<<12)+(r<<4);
    }
    private static void setup(Game g,int mode,int flags){
        for(int m:MODES){
            g.psr(m);
            for(int r=8;r<15;r++)g.R[r]=seed(m,r);
            g.spsr[m]=0x700000f7;
        }
        g.psr(flags|mode);
        g.R[5]=0x00123456;
    }
    private static int update(int old,int value,int fields,boolean allowed,boolean saved){
        int flags=(fields&8)!=0?value>>>28:old>>>28;
        int control=(fields&1)!=0&&allowed?(value&(saved?255:223))|(saved?0:old&32):old&255;
        return (flags<<28)|control;
    }
    public static void main(String[] args)throws Exception{
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detached required");
        Game g=new Game(new byte[0]);int defined=0,rejected=0;
        for(String row:Files.readAllLines(Paths.get(args[0]))){
            String[] v=row.split(" ");
            int pc=Integer.parseInt(v[0]),cond=Integer.parseInt(v[2]),fields=Integer.parseInt(v[3]),value=Integer.parseUnsignedInt(v[4]);
            String op=v[1];
            for(int flags:new int[]{0x10000000,0x60000000})for(int mode:MODES){
                setup(g,mode,flags);g.R[0]=value;
                boolean pass=cond==14||(cond==0)==((flags&0x40000000)!=0);
                boolean saved=op.endsWith("-s"),read=op.startsWith("mrs"),badSaved=saved&&(mode==USR||mode==SYS);
                boolean invalid=pass&&(badSaved||op.endsWith("bad-mode")&&mode!=USR);
                if(invalid){
                    try{Program.run(g,pc);throw new AssertionError("accepted unsupported "+op+" mode "+mode);}
                    catch(IllegalStateException e){if(!e.getMessage().contains(badSaved?"SPSR":"modo ARM"))throw e;}
                    eq(g.CPSR,flags|mode,"rejected status must remain untouched");
                    rejected++;continue;
                }
                int old=flags|mode,previous=g.spsr[mode],expected=old;
                if(Program.run(g,pc)==0)throw new AssertionError("missing vector "+row);
                if(read)eq(g.R[5],pass?saved?previous:old:0x00123456,"status read");
                else if(pass&&!saved)expected=update(old,value,fields,mode!=USR,false);
                eq(g.CPSR,expected,"live status "+row);
                eq(g.spsr[mode],pass&&saved&&!read?update(previous,value,fields,true,true):previous,"saved status "+row);
                for(int other:MODES)if(other!=mode)eq(g.spsr[other],0x700000f7,"other SPSR bank");
                for(int r=8;r<15;r++)eq(g.R[r],seed(expected&31,r),"visible bank r"+r);
                defined++;
            }
        }
        System.out.println("PASS "+defined+" defined status-register vectors across 7 modes; "+rejected+" unsupported accesses reported explicitly");
    }
}
