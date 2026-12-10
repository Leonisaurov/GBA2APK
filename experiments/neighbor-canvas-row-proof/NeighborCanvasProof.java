import java.util.*;

class NeighborCanvasProof {
    record Grid(int start,int width,int height,int[][] rows){}
    // Static canvas ownership comes from its independently decoded clear
    // and init routine. Runtime state is observed separately.
    record Canvas(int base,int capacityBytes){}
    record CanvasState(int vertex,int stride,int height){}
    interface Bus {
        int provedHalf(int address,int backing);
        void writeHalf(int address,int value);
        void originalCpuSet();
    }
    static boolean cart(int start,long end) {
        return start>=0x08000000 && end>start && end<=0x0a000000 && (start&1)==0;
    }
    static boolean workRam(int start,long end) {
        return start>=0x02000000 && end>start && end<=0x02040000 && (start&1)==0;
    }
    static boolean row(Bus g,int[] r,int returnEdge,int stackWidth,Canvas canvas,CanvasState state,Grid... owned) {
        int s=r[0], d=r[1], count=r[2], left=r[4];
        if ((returnEdge&1)==0 || r[14]!=returnEdge || r[3]!=0x1fffff || (r[13]&3)!=0 ||
            count!=stackWidth || count<1 || count>0x1fffff || s!=r[6] || d!=r[5] || left<1 || (s&1)!=0 || (d&1)!=0)
            return false;
        long end=(long)canvas.base+canvas.capacityBytes, used=2L*state.stride*state.height;
        if (!workRam(canvas.base,end) || state.vertex!=canvas.base || state.stride<1 || state.height<1 ||
            used<=0 || used>canvas.capacityBytes || d<canvas.base || d>=canvas.base+used)
            return false;
        long dst=(d-(long)canvas.base)/2, dx=dst%state.stride, dy=dst/state.stride;
        if (dx+count>state.stride || dy+left>state.height) return false;

        Grid grid=null;
        for(Grid candidate:owned){
            long e=(long)candidate.start+2L*candidate.width*candidate.height;
            if(candidate.width<1 || candidate.height<1 || !cart(candidate.start,e))return false;
            if(s>=candidate.start && s<e){
                if(grid!=null)return false;
                grid=candidate;
            }
        }
        if(grid==null || r[7]!=grid.width || grid.rows.length!=grid.height)return false;
        int index=(s-grid.start)/2, y=index/grid.width, x=index%grid.width;
        if(x+(long)count>grid.width || y+(long)left>grid.height)return false;
        int[] runs=grid.rows[y];
        if(runs==null)return false;
        // Preflight the entire backing row before any access; a rejected
        // invocation must not partly write or observe the translated bus.
        long pixels=0;
        for(int v:runs){
            int amt=v>>>16;
            if(amt==0 || (pixels+=amt)>grid.width)return false;
        }
        if(pixels!=grid.width)return false;
        int cursor=0, next=s, stop=x+count;
        for(int v:runs){
            int after=cursor+(v>>>16);
            for(int i=Math.max(cursor,x);i<Math.min(after,stop);i++){
                int value=g.provedHalf(next,v&65535);
                g.writeHalf(d,value);
                next+=2; d+=2;
            }
            cursor=after;
        }
        return true;
    }
    static void scoped(Bus g,int[] r,int edge,int width,Canvas c,CanvasState state,Grid... rows) {
        if(!row(g,r,edge,width,c,state,rows))g.originalCpuSet();
    }
    static final int EDGE=0x08000901, SRC=0x08001000, DST=0x02000100;
    static final Canvas CANVAS=new Canvas(DST,128);
    static final CanvasState STATE=new CanvasState(DST,8,4);
    static final Grid GRID=new Grid(SRC,6,4,new int[][]{
        {0x60010}, {0x10011,0x20022,0x10033,0x20044}, {0x50055,0x10066}, {0x60077}
    });
    static int[] regs(){
        int[] r=new int[16];
        r[0]=r[6]=SRC+14;r[1]=r[5]=DST+20;r[2]=3;r[3]=0x1fffff;r[4]=2;r[7]=6;r[13]=0x03007000;r[14]=EDGE;
        return r;
    }
    static class TestBus implements Bus {
        final List<String> order=new ArrayList<>();
        int fallback;
        public int provedHalf(int a,int b){
            order.add("r"+(a-SRC)+":"+b);
            return b^(a==SRC+16?0x100:0);
        }
        public void writeHalf(int a,int v){order.add("w"+(a-DST)+":"+v);}
        public void originalCpuSet(){fallback++;}
    }
    static void expect(boolean v){if(!v)throw new AssertionError();}
    static void nope(int[] r,int width,Canvas canvas,CanvasState state,Grid... grid){
        var bus=new TestBus();int[] before=r.clone();
        scoped(bus,r,EDGE,width,canvas,state,grid);
        expect(bus.fallback==1 && bus.order.isEmpty() && Arrays.equals(before,r));
    }
    public static void main(String[] args){
        var bus=new TestBus();int[] r=regs(),before=r.clone();
        scoped(bus,r,EDGE,3,CANVAS,STATE,GRID);
        expect(Arrays.equals(before,r) && bus.fallback==0);
        expect(bus.order.equals(List.of("r14:34","w20:34","r16:34","w22:290","r18:51","w24:51")));
        for(int lane:new int[]{3,4,5,6,7,13,14}){
            r=regs();r[lane]^=(lane==4?8:1);nope(r,3,CANVAS,STATE,GRID);
        }
        r=regs();r[2]|=0x04000000;nope(r,r[2],CANVAS,STATE,GRID);
        r=regs();r[2]|=0x01000000;nope(r,r[2],CANVAS,STATE,GRID);
        r=regs();r[6]=r[0]=SRC+20;nope(r,3,CANVAS,STATE,GRID); // crosses source row
        r=regs();r[5]=r[1]=DST+30;nope(r,3,CANVAS,STATE,GRID); // crosses destination row
        r=regs();r[6]=r[0]=SRC+38;nope(r,3,CANVAS,STATE,GRID); // remaining rows exceed height
        r=regs();r[5]=r[1]=DST+128;nope(r,3,CANVAS,STATE,GRID); // just past canvas allocation
        nope(regs(),2,CANVAS,STATE,GRID);
        r=regs();r[2]=0;nope(r,0,CANVAS,STATE,GRID);
        r=regs();r[5]=r[1]=DST-2;nope(r,3,CANVAS,STATE,GRID);
        nope(regs(),3,CANVAS,new CanvasState(DST+2,8,4),GRID);
        nope(regs(),3,CANVAS,new CanvasState(DST,8,9),GRID);
        nope(regs(),3,CANVAS,new CanvasState(DST,Integer.MAX_VALUE,Integer.MAX_VALUE),GRID);
        nope(regs(),3,CANVAS,STATE);
        nope(regs(),3,CANVAS,STATE,GRID,GRID);
        nope(regs(),3,CANVAS,STATE,new Grid(SRC,6,4,new int[][]{{0x60010},{0x60022,0},{0x60055},{0x60077}}));
        System.out.println("PASS clipped neighbor row, 22 fail-closed controls, ordered bus, no register changes");
    }
}
