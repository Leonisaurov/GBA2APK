package com.gba2apk.game;

import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Arrays;

/**
 * Per-Game receipt state for one statically translated WRAM image. Receives
 * observations of DMA bus operations, never RAM or an instruction decoder.
 * Only a matched and completed transfer grants its exact physical lanes.
 */
final class FragmentedThumbCode {
    private static final int ROM_BASE=0x08000000, ROM_END=0x0a000000;
    private static final int MAX_BYTES=256, MAX_SITES=64, DMA_CONTROL=0x8000;
    private final String imageId;
    private final int physicalBase,virtualBase,bytes;
    private final byte[] heads;
    private final boolean[] installed;
    private final Signature[] signatures;
    private Ticket active;
    private boolean owned;

    synchronized boolean claimGame(){
        if(owned)return false;
        owned=true;clear();return true;
    }

    static final class Signature {
        final int site,source,destination,count,lastLatch,physical;
        private final boolean pinnedLatch;
        private final byte[] streamDigest;
        Signature(int site,int source,int destination,int count,int lastLatch,String beatSha256) {
            this(site,source,destination,count,lastLatch,true,beatSha256);
        }
        Signature(int site,int source,int destination,int count,String beatSha256) {
            this(site,source,destination,count,0,false,beatSha256);
        }
        private Signature(int site,int source,int destination,int count,int lastLatch,boolean pinnedLatch,
                          String beatSha256) {
            if((site&3)!=0||site<ROM_BASE+0xc0||site>ROM_END-4||count<1||count>MAX_BYTES/2||
                    (source&1)!=0||
                    !(source>=ROM_BASE+0xc0&&source<=ROM_END-count*2||physical(source,count*2,true)>=0)||
                    (destination&1)!=0||(lastLatch>>>16)!=(lastLatch&65535))
                throw new IllegalArgumentException("geometría DMA3 fragmentada inválida");
            int p=physical(destination,count*2,true);
            if(p<0)throw new IllegalArgumentException("destino DMA3 fragmentado inválido");
            this.site=site;this.source=source;this.destination=destination;
            this.count=count;this.lastLatch=lastLatch;this.physical=p;this.pinnedLatch=pinnedLatch;
            streamDigest=digestBytes(beatSha256);
        }
        private boolean sameFragment(Signature s) {
            return physical==s.physical&&source==s.source&&count==s.count&&
                    pinnedLatch==s.pinnedLatch&&lastLatch==s.lastLatch&&Arrays.equals(streamDigest,s.streamDigest);
        }
    }

    static final class Ticket {
        private final Signature signature;
        private final MessageDigest digest=sha256();
        private int seen,last,writeMask;
        private Ticket(Signature s){signature=s;}
    }

    FragmentedThumbCode(String imageId,int physicalBase,int bytes,int virtualBase,
                        int[] instructionHeads,Signature... signatures) {
        digestBytes(imageId); // the pretranslated image ID is a canonical SHA-256 hex string
        if(bytes<4||bytes>MAX_BYTES||(bytes&1)!=0||(physicalBase&1)!=0||(virtualBase&1)!=0||
                physical(physicalBase,bytes,true)!=physicalBase||physicalBase<0||
                physical(virtualBase,bytes,true)!=physicalBase||
                instructionHeads==null||instructionHeads.length<2||(instructionHeads.length&1)!=0||
                instructionHeads.length>bytes||signatures==null||
                signatures.length<2||signatures.length>MAX_SITES)
            throw new IllegalArgumentException("imagen Thumb fragmentada inválida");
        this.imageId=imageId;this.physicalBase=physicalBase;this.virtualBase=virtualBase;this.bytes=bytes;
        this.signatures=signatures.clone();
        heads=new byte[bytes];installed=new boolean[bytes];
        boolean[] used=new boolean[bytes];
        for(int i=0;i<instructionHeads.length;i+=2){
            int a=instructionHeads[i],w=instructionHeads[i+1],off=a-virtualBase;
            if((a&1)!=0||a<virtualBase||a>=virtualBase+bytes||(w!=2&&w!=4)||off>bytes-w)
                throw new IllegalArgumentException("cabecera Thumb fragmentada inválida");
            for(int j=off;j<off+w;j++){
                if(used[j])throw new IllegalArgumentException("instrucciones Thumb solapadas");
                used[j]=true;
            }
            heads[off]=(byte)w;
        }
        if(heads[0]==0)throw new IllegalArgumentException("falta inicio Thumb fragmentado");
        Signature[] lanes=new Signature[bytes];int distinct=0;
        for(int i=0;i<this.signatures.length;i++){
            Signature s=this.signatures[i];
            if(s==null||s.physical<physicalBase||s.physical>physicalBase+bytes-s.count*2)
                throw new IllegalArgumentException("firma fuera de imagen Thumb");
            for(int j=0;j<i;j++)if(this.signatures[j].site==s.site)
                throw new IllegalArgumentException("sitio DMA3 duplicado");
            int off=s.physical-physicalBase;
            if(lanes[off]==null)distinct++;
            for(int q=off;q<off+s.count*2;q++){
                if(lanes[q]!=null&&!lanes[q].sameFragment(s))
                    throw new IllegalArgumentException("firmas DMA3 en conflicto");
                lanes[q]=s;
            }
        }
        if(distinct<2)throw new IllegalArgumentException("imagen Thumb no fragmentada");
        for(int off=0;off<bytes;off++)
            if(lanes[off]==null)throw new IllegalArgumentException("cobertura DMA3 incompleta");
        // Either one or two disjoint fragments may supply a complete BL;
        // each halfword must have one owner, and check() requires all lanes.
        for(int off=0;off<bytes;off++)if(heads[off]==4&&
                (!lanes[off].sameFragment(lanes[off+1])||!lanes[off+2].sameFragment(lanes[off+3])))
            throw new IllegalArgumentException("par Thumb sin dos mitades certificadas");
    }

    /** Must be called before the first observed write, from the exact source site. */
    Ticket begin(int site,int channel,int source,int destination,int control,int count,boolean idle) {
        if(active!=null||channel!=3||control!=DMA_CONTROL||!idle)return null;
        for(Signature s:signatures)if(s.site==site&&s.source==source&&s.destination==destination&&s.count==count){
            int from=s.physical-physicalBase;
            Arrays.fill(installed,from,from+count*2,false);
            active=new Ticket(s);return active;
        }
        return null;
    }

    /** One observed unsigned 16-bit little-endian beat, in true DMA order. */
    boolean beat(Ticket ticket,int source,int destination,int halfword) {
        if(active==null||active!=ticket)return false;
        Signature s=ticket.signature;
        if(ticket.seen>=s.count||source!=s.source+ticket.seen*2||
                destination!=s.destination+ticket.seen*2||(halfword&~65535)!=0||
                ticket.writeMask!=3){
            clear();return false;
        }
        ticket.digest.update((byte)halfword);
        ticket.digest.update((byte)(halfword>>>8));
        ticket.last=halfword;ticket.seen++;ticket.writeMask=0;return true;
    }

    /** Commits only after matching end addresses, enable clear, latch and digest. */
    boolean finish(Ticket ticket,int nextSource,int nextDestination,int finalControl,
                   int latch,boolean latchKnown,boolean idle) {
        if(active==null||active!=ticket)return false;
        active=null;
        Signature s=ticket.signature;
        if(ticket.seen!=s.count||nextSource!=s.source+s.count*2||nextDestination!=s.destination+s.count*2||
                finalControl!=0||!latchKnown||!idle||(s.pinnedLatch&&latch!=s.lastLatch)||
                latch!=(ticket.last|(ticket.last<<16))||
                !MessageDigest.isEqual(s.streamDigest,ticket.digest.digest()))return false;
        int off=s.physical-physicalBase;
        Arrays.fill(installed,off,off+s.count*2,true);
        return true;
    }

    /** Physical alias invalidation for every other store, including equal data. */
    void invalidate(int address,int length){invalidate(address,length,null);}

    void invalidate(int address,int length,Ticket ownTicket) {
        if(active!=null&&active==ownTicket){
            final int next=active.signature.destination+active.seen*2;
            if(active.seen>=active.signature.count||length<1||length>2||
                    address<next||address>next+2-length)active=null;
            else {
                int mask=((1<<length)-1)<<(address-next);
                if((active.writeMask&mask)!=0)active=null;
                else active.writeMask|=mask;
            }
        }else active=null;
        if(length<1){clear();return;}
        // Match Game.store's bus region selection for revocation only.
        // Signatures and launch keys keep their original exact addresses.
        int region=(address>>>24)&15;
        if(region!=2&&region!=3)return;
        int start=physical(address&0x0fffffff,length,false);
        if(start<0){clear();return;} // wrapped/unknown geometry
        int lo=Math.max(start,physicalBase),hi=Math.min(start+length,physicalBase+bytes);
        if(lo<hi)Arrays.fill(installed,lo-physicalBase,hi-physicalBase,false);
    }

    /** A failed/abandoned transfer cannot inherit its old receipt. */
    void abort(Ticket ticket){if(active!=null&&active==ticket)active=null;}

    /** Call on reset and when restoring a snapshot without receipt provenance. */
    void clear(){active=null;Arrays.fill(installed,false);}

    /** Logical PC is exact; a physical mirror does not grant another key. */
    boolean check(String expectedImage,int pc,int width) {
        if(active!=null||!imageId.equals(expectedImage)||pc<virtualBase||pc>=virtualBase+bytes||
                (width!=2&&width!=4))return false;
        int off=pc-virtualBase;
        if(heads[off]!=width)return false;
        for(int i=off;i<off+width;i++)if(!installed[i])return false;
        return true;
    }

    private static int physical(int address,int length,boolean excludeVector) {
        int region=address>>>24;
        if((region!=2&&region!=3)||length<1)return -1;
        int mask=region==2?0x3ffff:0x7fff,off=address&mask;
        int end=region==3&&excludeVector?0x7ffc:mask+1;
        return length<=end-off?(region<<24)|off:-1;
    }

    private static MessageDigest sha256() {
        try{return MessageDigest.getInstance("SHA-256");}
        catch(NoSuchAlgorithmException e){throw new AssertionError(e);}
    }

    private static byte[] digestBytes(String hex) {
        if(hex==null||hex.length()!=64)throw new IllegalArgumentException("SHA-256 inválido");
        byte[] out=new byte[32];
        for(int i=0;i<out.length;i++)out[i]=(byte)((digit(hex.charAt(i*2))<<4)|digit(hex.charAt(i*2+1)));
        return out;
    }

    private static int digit(char c) {
        if(c>='0'&&c<='9')return c-'0';
        if(c>='a'&&c<='f')return c-'a'+10;
        throw new IllegalArgumentException("SHA-256 no canónico");
    }
}
