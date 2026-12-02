package com.gba2apk.game;

public final class CpuSetBankProbe {
    interface Step { void run(); }
    private static void reject(Step s,String text){
        try{s.run();}
        catch(IllegalStateException e){if(e.getMessage().contains(text))return;throw e;}
        throw new AssertionError("se esperaba rechazo: "+text);
    }
    public static void main(String[] args){
        int bank=Integer.parseInt(args[0]);Game g=new Game(new byte[0]);
        reject(()->g.requireStartupCode(bank,2),"todavía no preparada");
        Game unrelated=new Game(new byte[0]);unrelated.R[1]=bank;unrelated.R[14]=0x08000401;
        if(NativeCpuSetBank.copy0(unrelated))throw new AssertionError("se aceptó un llamador no probado");
        g.stepFrame(700000);
        if(args.length>1&&args[1].equals("predbx")){
            if(!Program.NO_CARTRIDGE||g.R[0]!=0x25||g.R[7]!=0x49||(g.CPSR&32)==0)
                throw new AssertionError("untaken predicated BX did not fall through in ARM");
            int target=bank+Integer.parseInt(args[2]),link=Integer.parseInt(args[3]);
            g.R[0]=0;g.R[15]=bank;
            boolean found=false;
            for(int i=0;i<10&&(g.pc()|1)!=link;i++){
                boolean thumb=(g.CPSR&32)!=0;
                if(g.pc()==target){if(!thumb)throw new AssertionError("predicated BX did not enter Thumb mode");found=true;}
                if(Program.run(g,g.pc()|(thumb?1:0))==0)throw new AssertionError("untranslated predicated BX");
            }
            if(!found||g.R[0]!=0x47||g.pc()!=(link&~1)||(g.CPSR&32)==0||g.R[2]!=(target|1))
                throw new AssertionError("wrong target/mode/LR after copied predicated BX");
            System.out.println("PASS copied predicated ARM BX enters Thumb only when taken");
            return;
        }
        if(args.length>1&&args[1].equals("alias")){
            int reg=Integer.parseInt(args[2]),link=Integer.parseInt(args[3]);
            if(!Program.NO_CARTRIDGE||g.R[7]!=0x49||g.R[4]!=(bank|1)||g.R[reg]!=link||(g.CPSR&32)==0)
                throw new AssertionError("copied aliased LR did not return to the live Thumb caller");
            reject(()->g.requireStartupCode(bank+4,2),"todavía no preparada");
            // Replay the emitted instructions with an ARM return address.
            // No code is seeded there; compare exact CPU state before dispatch.
            int armReturn=0x08000400;
            g.R[15]=bank;g.R[14]=armReturn;
            if(Program.run(g,bank|1)==0||Program.run(g,(bank+2)|1)==0||
                g.R[reg]!=armReturn||g.pc()!=armReturn||(g.CPSR&32)!=0)
                throw new AssertionError("copied aliased LR did not switch to the live ARM return");
            System.out.println("PASS copied Thumb MOV Rm,LR; BX Rm uses live LR and both modes");
            return;
        }
        if(args.length>1&&args[1].equals("armlit")){
            int raw=Integer.parseInt(args[2]),target=raw&~1,link=Integer.parseInt(args[3]);
            if(!Program.NO_CARTRIDGE||g.R[0]!=0x29||g.R[7]!=0x49||(g.CPSR&32)==0)
                throw new AssertionError("untaken BXNE did not preserve fallthrough");
            g.R[0]=0;g.R[15]=bank;boolean visited=false;
            for(int i=0;i<12&&(g.pc()|1)!=link;i++){
                boolean thumb=(g.CPSR&32)!=0;
                if(g.pc()==target){if(thumb!=((raw&1)!=0))throw new AssertionError("wrong target ISA");visited=true;}
                if(Program.run(g,g.pc()|(thumb?1:0))==0)throw new AssertionError("untranslated branch");
            }
            if(!visited||g.R[0]!=0x4b||g.R[2]!=raw||g.pc()!=(link&~1)||(g.CPSR&32)==0)
                throw new AssertionError("wrong copied target or return");
            for(int bad:new int[]{raw^1,raw+4,0x08000200}){
                g.ww(bank+36,bad);
                for(boolean taken:new boolean[]{false,true}){
                    g.CPSR=taken?0x1f:0x4000001f;g.R[15]=bank+8;
                    if(Program.run(g,bank+8)==0||g.R[2]!=bad||g.pc()!=bank+12)
                        throw new AssertionError("literal read did not preserve the live guest value");
                    if(taken)reject(()->Program.run(g,bank+12),"destino de llamada RAM no comprobado");
                    else if(Program.run(g,bank+12)==0||g.pc()!=bank+16||(g.CPSR&32)!=0)
                        throw new AssertionError("false predicate ran a guard or changed mode");
                }
            }
            System.out.println("PASS copied ARM literal/BXNE guards live targets only when taken");
            return;
        }
        if(args.length>1&&args[1].equals("movloop")){
            int entry=bank+Integer.parseInt(args[2]);
            if(!Program.NO_CARTRIDGE||(g.pc()!=entry&&g.pc()!=entry+4)||
                (g.CPSR&32)==0||g.R[14]!=((bank+4)|1)||g.R[7]==0x49)
                throw new AssertionError("nonreturning Thumb BL left its copied loop or changed the live link");
            reject(()->g.requireStartupCode(bank+4,2),"todavía no preparada");
            reject(()->g.requireStartupCode(entry+2,2),"todavía no preparada");
            System.out.println("PASS copied Thumb BL never returns from MOV PC,PC local loop");
            return;
        }
        if(args.length>1&&args[1].equals("addpc")){
            int target=bank+Integer.parseInt(args[2]);
            if(!Program.NO_CARTRIDGE||g.R[0]!=Integer.parseInt(args[3])||
                g.R[3]!=Integer.parseInt(args[4])||g.R[4]!=(bank|1)||g.R[7]!=0x49||(g.CPSR&32)==0)
                throw new AssertionError("ADD PC used the wrong phase/mode or executed the skipped canary");
            g.requireStartupCode(target,2);
            reject(()->g.requireStartupCode(target-2,2),"todavía no preparada");
            System.out.println("PASS copied Thumb MOVS; ADD PC preserves phase and live producer");
            return;
        }
        if(args.length>1&&args[1].equals("exception")){
            if(!Program.NO_CARTRIDGE||g.R[7]!=0x49||(g.CPSR&32)==0)
                throw new AssertionError("cold untaken exception return did not preserve the caller");
            for(int saved:new int[]{0xa000001f,0x6000003f}){
                g.psr(0x1f);g.R[13]=0x03007ee0;g.R[14]=0x66;
                g.psr(0x92);g.R[13]=0x03007b00;g.spsr[0x12]=saved;
                g.ww(0x03007b00,0xa5a52322);g.ww(0x03007b04,bank+12);
                g.R[15]=bank+8;
                if(Program.run(g,bank+8)==0||g.pc()!=bank+12||g.CPSR!=saved||g.R[0]!=0xa5a52322||
                    g.R[13]!=0x03007ee0||g.R[14]!=0x66||g.sp[0x12]!=0x03007b08)
                    throw new AssertionError("wrong PC, SPSR.T, loaded register or banked SP");
            }
            System.out.println("PASS copied ARM LDM^ restores both modes from SPSR using one even PC");
            return;
        }
        if(args.length>1&&args[1].equals("armpc")){
            if(!Program.NO_CARTRIDGE||g.R[0]!=0x21||g.R[7]!=0x49||(g.CPSR&32)==0)
                throw new AssertionError("untaken ARM predicate did not return through fallthrough");
            int target=bank+Integer.parseInt(args[2]),link=Integer.parseInt(args[3]);
            g.R[0]=0;g.R[15]=bank;
            boolean found=false;
            for(int i=0;i<10&&(g.pc()|1)!=link;i++){
                boolean thumb=(g.CPSR&32)!=0;
                if(g.pc()==target){if(thumb)throw new AssertionError("wrong predicate destination ISA");found=true;}
                if(Program.run(g,g.pc()| (thumb?1:0))==0)throw new AssertionError("missing ARM bank branch");
            }
            if(!found||g.R[0]!=0x43||g.pc()!=(link&~1)||(g.CPSR&32)==0)
                throw new AssertionError("taken ARM predicate changed destination, marker or ARM-to-Thumb return");
            System.out.println("PASS copied PC-relative ARM arithmetic, taken and untaken, no ROM");
            return;
        }
        if(args.length>1&&args[1].equals("movpc")){
            int target=bank+Integer.parseInt(args[2]);
            if(!Program.NO_CARTRIDGE||g.R[0]!=Integer.parseInt(args[3])||g.R[4]!=(bank|1)||
                g.R[7]!=0x49||(g.CPSR&32)==0)
                throw new AssertionError("MOV PC,PC changed phase, state or executed the skipped canary");
            g.requireStartupCode(target,2);
            reject(()->g.requireStartupCode(target-2,2),"todavía no preparada");
            System.out.println("PASS copied Thumb MOV PC,PC preserves halfword phase and skips canary");
            return;
        }
        if(args.length>1&&args[1].equals("movLit")){
            int target=bank+Integer.parseInt(args[2]);
            if(!Program.NO_CARTRIDGE||g.R[7]!=0x49||g.R[0]!=Integer.parseInt(args[3])||
                (g.R[3]&~1)!=target||(g.CPSR&32)==0)
                throw new AssertionError("wrong cold Thumb literal destination");
            for(int val:new int[]{target,target|1,target+2,0x08000201}){
                g.ww(bank+28,val);g.R[15]=bank;
                if(Program.run(g,bank|1)==0||g.R[3]!=val||g.pc()!=bank+2)
                    throw new AssertionError("literal read did not preserve live guest value");
                if((val&~1)==target){
                    if(Program.run(g,(bank+2)|1)==0||g.pc()!=target||(g.CPSR&32)==0)
                        throw new AssertionError("MOV PC must preserve phase and ignore bit 0");
                }else{
                    reject(()->Program.run(g,(bank+2)|1),"destino de llamada RAM no comprobado");
                    if((g.CPSR&32)==0||g.pc()!=bank+2)throw new AssertionError("guard executed the denied branch");
                }
            }
            System.out.println("PASS copied Thumb literal MOV PC ignores bit 0 but guards other addresses");
            return;
        }
        if(args.length>1&&args[1].equals("literalThumb")){
            int target=bank+Integer.parseInt(args[2]);
            if(!Program.NO_CARTRIDGE||g.R[7]!=0x49||g.R[0]!=Integer.parseInt(args[3])||
                g.R[3]!=(target|1)||(g.CPSR&32)==0)
                throw new AssertionError("wrong Thumb phase or missed copied literal target");
            for(int bad:new int[]{target,(target+2)|1,0x08000201}){
                g.ww(bank+28,bad);g.R[15]=bank;
                if(Program.run(g,bank|1)==0||g.R[3]!=bad||g.pc()!=bank+2)
                    throw new AssertionError("literal read did not preserve live guest value");
                reject(()->Program.run(g,(bank+2)|1),"destino de llamada RAM no comprobado");
                if((g.CPSR&32)==0||g.pc()!=bank+2)throw new AssertionError("guard executed the denied branch");
            }
            System.out.println("PASS copied mutable Thumb literal to Thumb preserves phase and raw target tag");
            return;
        }
        if(args.length>1&&args[1].equals("literal")){
            if(!Program.NO_CARTRIDGE||g.R[7]!=0x49||g.R[0]!=Integer.parseInt(args[2])||
                g.R[3]!=bank+16||(g.CPSR&32)==0)
                throw new AssertionError("wrong relocated ARM tail or Thumb return");
            for(int bad:new int[]{bank+16|1,bank+20,0x08000200}){
                g.ww(bank+28,bad);
                g.R[15]=bank;
                if(Program.run(g,bank|1)==0||g.R[3]!=bad||g.pc()!=bank+2)
                    throw new AssertionError("literal read did not preserve the live guest value");
                reject(()->Program.run(g,(bank+2)|1),"destino de llamada RAM no comprobado");
                if((g.CPSR&32)==0||g.pc()!=bank+2)throw new AssertionError("guard executed the denied branch");
            }
            System.out.println("PASS copied mutable Thumb literal to ARM with live BX guard");
            return;
        }
        if(args.length>1&&args[1].equals("tagged")){
            int target=bank+Integer.parseInt(args[2]);
            if(!Program.NO_CARTRIDGE||g.R[7]!=0x49||g.R[0]!=Integer.parseInt(args[3])||
                g.R[2]!=(target|1)||(g.CPSR&32)==0)
                throw new AssertionError("the copied tagged Thumb branch used the wrong address, value or mode");
            g.requireStartupCode(target,2);
            g.wh(target,0x46c0);
            reject(()->g.requireStartupCode(target,2),"todavía no preparada");
            System.out.println("PASS copied Thumb ADR; ADD tag; BX to relocated Thumb target");
            return;
        }
        if(args.length>1){
            boolean arm=args[1].equals("2");
            if(arm?g.pc()!=bank+20||(g.CPSR&32)!=0:
                g.pc()<bank+18||g.pc()>bank+22||(g.CPSR&32)==0||g.R[7]!=0x51)
                throw new AssertionError("el grafo cerrado no permaneció en el banco");
            reject(()->g.requireStartupCode(bank+4,2),"todavía no preparada");
            System.out.println("PASS la llamada sin retorno conserva el bucle y no traduce la palabra posterior");
            return;
        }
        if(g.R[7]!=0x49||g.R[0]!=0x02023456||(g.CPSR&32)==0)
            throw new AssertionError("la rutina trasladada no volvió al llamador Thumb");
        if(g.rw(bank+24)!=0x02023456)throw new AssertionError("literal PC perdido");
        reject(()->g.rb(bank),"IWRAM no convertido");
        reject(()->g.rb(bank+12),"IWRAM no convertido");
        g.requireStartupCode(bank,2);
        g.wh(bank,0x46c0);reject(()->g.requireStartupCode(bank,2),"todavía no preparada");
        System.out.println("PASS copia CpuSet, salto Thumb→ARM→Thumb y guardas de escritura");
    }
}
