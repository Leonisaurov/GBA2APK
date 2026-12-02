package com.gba2apk.game;
import java.util.WeakHashMap;

final class ScopedPrototype {
    static final int SCHEDULER=0x0800011d, ENTRY=0x08000145, CONT=0x0800014b;
    static final int OUT=0x08000155, RETURN=0x0800015f, CALLER=0x08000121;
    static final int IRQ=0x08000180, ROW=0x02000600;
    static final int ENTRY_PENDING=1, BODY=2, OUT_START=3, OUT_RETURN=4, CONT_PENDING=5;
    static final class Permit {
        int phase=ENTRY_PENDING;
        final int sp, mode;
        Permit(Game g){ sp=g.R[13]; mode=g.CPSR&63; }
    }
    private static final WeakHashMap<Game,Permit> pending=new WeakHashMap<>();
    static boolean open(Game g){return pending.containsKey(g);}
    private static int key(Game g){return (g.R[15]&~1)|((g.CPSR&32)>>>5);}
    private static boolean caller(Game g,Permit p){return p!=null&&(g.CPSR&63)==p.mode&&g.R[13]==p.sp;}
    private static boolean adm(Game g){return (g.CPSR&63)==0x3f && g.R[7]==ROW && g.rw(ROW+20)==ENTRY && (g.CPSR&(1<<30))!=0;}
    private static int reject(Game g){pending.remove(g);return 0;}
    static int run(Game g,int k){
        Permit p=pending.get(g);
        if(k==SCHEDULER){
            if(p!=null||key(g)!=k||!adm(g))return reject(g);
            int n=JavaBlock0.run(g,k);
            if(n<=0||key(g)!=ENTRY||g.R[14]!=CALLER)return reject(g);
            pending.put(g,new Permit(g));
            return n;
        }
        if(k==ENTRY||k==CONT){
            if(!caller(g,p)||key(g)!=k)return reject(g);
            if(k==ENTRY){
                if(p.phase!=ENTRY_PENDING||!adm(g)||g.R[14]!=CALLER)return reject(g);
                p.phase=BODY;
                int n=JavaBlock0.runPrivate(g,k);
                if(n<=0||key(g)!=OUT||g.R[14]!=CONT||g.R[4]!=CALLER)return reject(g);
                p.phase=OUT_START;
                return n;
            }
            if(p.phase!=CONT_PENDING||g.R[4]!=CALLER)return reject(g);
            p.phase=BODY;
            int n=JavaBlock0.runPrivate(g,k);
            if(n<=0||key(g)!=CALLER)return reject(g);
            pending.remove(g);
            return n;
        }
        if(p!=null){
            // This one fixture's only IRQ entry. The real trampoline restores its saved
            // PC and mode in Game, before the continuation reaches Program.run.
            if(k==IRQ && (g.CPSR&31)==0x12)return JavaBlock0.run(g,k);
            if(!caller(g,p)||key(g)!=k)return reject(g);
            if(k==OUT&&p.phase==OUT_START){
                int n=JavaBlock0.run(g,k);
                if(n<=0||key(g)!=RETURN)return reject(g);
                p.phase=OUT_RETURN;
                return n;
            }
            if(k==RETURN&&p.phase==OUT_RETURN){
                if(g.R[14]!=CONT)return reject(g);
                int n=JavaBlock0.run(g,k);
                if(n<=0||key(g)!=CONT)return reject(g);
                p.phase=CONT_PENDING;
                return n;
            }
            return reject(g);
        }
        return JavaBlock0.run(g,k);
    }
}
