package app.gbamaker.maker;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

/** Edits two literal attributes in the bundled Player's compiled manifest. */
final class PackageId {
    static final String PREFIX="app.gbamaker.game.";
    static final String TEMPLATE=PREFIX+"g0000000000000000";
    static final String DEFAULT_LABEL="Juego GBA";
    private static final String ANDROID="http://schemas.android.com/apk/res/android";
    private static final int LIMIT=2*1024*1024;
    private static final int LABEL_ID=0x01010001;
    private static final Pattern ID=Pattern.compile("app[.]gbamaker[.]game[.][a-z][a-z0-9_]*(?:[.][a-z][a-z0-9_]*)*");
    private PackageId(){}

    static String forDigest(byte[] digest){
        if(digest==null||digest.length!=32)throw new IllegalArgumentException("Expected SHA-256");
        StringBuilder v=new StringBuilder(PREFIX+"g");
        for(int i=0;i<8;i++)v.append(String.format(Locale.ROOT,"%02x",digest[i]&255));
        return v.toString();
    }

    static void validateId(String value)throws IOException{
        if(value==null||value.length()>120||!ID.matcher(value).matches())
            throw new IOException("El identificador debe empezar con "+PREFIX+" y usar segmentos en minúsculas");
    }

    static void validateLabel(String value)throws IOException{
        if(value==null || value.isEmpty() || value.length()>128 || value.codePointCount(0,value.length())>64
                || !value.equals(value.trim()))
            throw new IOException("El nombre debe tener de 1 a 64 caracteres sin espacios al inicio o al final");
        boolean seenGraphic=false;
        for(int i=0;i<value.length();){
            int c=value.codePointAt(i);i+=Character.charCount(c);
            int type=Character.getType(c);
            if(type==Character.CONTROL || type==Character.SURROGATE
                    || type==Character.LINE_SEPARATOR||type==Character.PARAGRAPH_SEPARATOR
                    || (c>=0x202a&&c<=0x202e) || (c>=0x2066&&c<=0x2069)
                    || c==0x061c || c==0x200e || c==0x200f)
                throw new IOException("El nombre contiene caracteres de control o dirección invisibles");
            if(!Character.isWhitespace(c)&&!Character.isSpaceChar(c)&&type!=Character.FORMAT
                    && type!=Character.NON_SPACING_MARK && type!=Character.ENCLOSING_MARK
                    && type!=Character.COMBINING_SPACING_MARK)seenGraphic=true;
        }
        if(!seenGraphic)throw new IOException("El nombre debe incluir caracteres visibles");
    }

    static byte[] replace(byte[] manifest,String id)throws IOException{
        return replace(manifest,id,DEFAULT_LABEL);
    }

    static byte[] replace(byte[] manifest,String id,String label)throws IOException{
        validateId(id);validateLabel(label);
        if(manifest==null||manifest.length<16||manifest.length>LIMIT)throw bad("tamaño del manifiesto");
        Chunk file=new Chunk(manifest,0,manifest.length);
        if(file.type!=3||file.header!=8||file.end!=manifest.length)throw bad("cabecera XML");
        Pool pool=new Pool(new Chunk(manifest,8,file.end));
        int[] map=new int[0];
        int p=pool.chunk.end;
        if(p<file.end&&u16(manifest,p)==0x0180){
            Chunk ids=new Chunk(manifest,p,file.end);
            if(ids.header!=8||(ids.size-8)%4!=0||(ids.size-8)/4>pool.count)throw bad("mapa de recursos");
            map=new int[(ids.size-8)/4];
            for(int i=0;i<map.length;i++)map[i]=i32(manifest,p+8+4*i);
            p=ids.end;
        }
        Deque<Pair> elements=new ArrayDeque<>(),namespaces=new ArrayDeque<>();
        boolean root=false,application=false;
        int packageAt=-1,labelAt=-1;
        while(p<file.end){
            Chunk n=new Chunk(manifest,p,file.end);
            if(n.header!=16)throw bad("cabecera de nodo");
            pool.optional(i32(manifest,p+12));
            int q=p+n.header, payload=n.end-q;
            if(n.type==0x100||n.type==0x101){
                if(payload!=8)throw bad("espacio de nombres XML");
                int first=i32(manifest,q),second=i32(manifest,q+4);
                pool.optional(first);pool.string(second);
                Pair spec=new Pair(first,second,elements.size());
                if(n.type==0x100)namespaces.push(spec);
                else if(namespaces.isEmpty()||!namespaces.pop().same(spec))throw bad("cierre de espacio de nombres");
            }else if(n.type==0x102){
                if(payload<20)throw bad("etiqueta XML incompleta");
                int ns=i32(manifest,q), name=i32(manifest,q+4), depth=elements.size();
                String local=pool.string(name);
                pool.optional(ns);
                if(depth==0){
                    if(root||ns!=-1||!"manifest".equals(local))throw bad("raíz manifest ambigua");
                    root=true;
                }
                boolean app=depth==1&&ns==-1&&"application".equals(local);
                if(app){
                    if(application)throw bad("más de un elemento application");
                    application=true;
                }
                int offset=u16(manifest,q+8),size=u16(manifest,q+10),count=u16(manifest,q+12);
                if(offset!=20||size!=20||(long)offset+(long)size*count!=payload
                        || u16(manifest,q+14)>count||u16(manifest,q+16)>count||u16(manifest,q+18)>count)
                    throw bad("posición de atributos");
                Set<String> names=new HashSet<>();
                for(int i=0;i<count;i++){
                    int a=q+offset+i*size,aName=i32(manifest,a+4);
                    String aNs=pool.optional(i32(manifest,a)),aLocal=pool.string(aName);
                    if(!names.add((aNs==null?"":aNs)+"\u0000"+aLocal))throw bad("atributo duplicado");
                    String raw=pool.optional(i32(manifest,a+8));
                    int type=typed(manifest,a+12);
                    String value=type==3?pool.string(i32(manifest,a+16)):null;
                    int res=aName<map.length?map[aName]:0;
                    if(depth==0&&aNs==null&&"package".equals(aLocal)){
                        if(packageAt!=-1||res!=0)throw bad("atributo package ambiguo");
                        literal(TEMPLATE,raw,value);
                        packageAt=a;
                    }
                    if(app&&ANDROID.equals(aNs)&&"label".equals(aLocal)){
                        if(labelAt!=-1||res!=LABEL_ID)throw bad("atributo android:label ambiguo");
                        literal(DEFAULT_LABEL,raw,value);
                        labelAt=a;
                    }
                }
                elements.push(new Pair(ns,name,depth));
            }else if(n.type==0x103){
                if(payload!=8||elements.isEmpty())throw bad("cierre de etiqueta XML");
                Pair end=new Pair(i32(manifest,q),i32(manifest,q+4),elements.size()-1);
                if(!elements.pop().same(end))throw bad("jerarquía XML");
            }else if(n.type==0x104){
                if(payload!=12||elements.isEmpty())throw bad("dato XML inválido");
                pool.string(i32(manifest,q));
                if(typed(manifest,q+4)==3)pool.string(i32(manifest,q+8));
            }else throw bad("tipo de nodo XML no admitido");
            p=n.end;
        }
        if(!root||!application||!elements.isEmpty()||!namespaces.isEmpty()||packageAt<0||labelAt<0)
            throw bad("atributos de Player ausentes");

        String[] additions=new String[2];int count=0;
        byte[] edited=manifest.clone();
        if(!TEMPLATE.equals(id)){
            fixLiteral(edited,packageAt,pool.count+count);
            additions[count++]=id;
        }
        if(!DEFAULT_LABEL.equals(label)){
            fixLiteral(edited,labelAt,pool.count+count);
            additions[count++]=label;
        }
        if(count==0)return edited;
        byte[] rebuilt=pool.extend(additions,count);
        int oldEnd=pool.chunk.end,delta=rebuilt.length-pool.chunk.size;
        if(edited.length+delta>LIMIT)throw bad("resultado demasiado grande");
        byte[] result=new byte[edited.length+delta];
        System.arraycopy(edited,0,result,0,8);
        put32(result,4,result.length);
        System.arraycopy(rebuilt,0,result,8,rebuilt.length);
        System.arraycopy(edited,oldEnd,result,oldEnd+delta,edited.length-oldEnd);
        return result;
    }

    private static IOException bad(String why){
        return new IOException("Manifiesto binario de Player no válido: "+why);
    }
    private static void literal(String expected,String raw,String value)throws IOException{
        if(!expected.equals(value)||(raw!=null&&!expected.equals(raw)))throw bad("literal de plantilla inesperado");
    }
    private static void fixLiteral(byte[] b,int a,int index)throws IOException{
        if(i32(b,a+8)!=-1)put32(b,a+8,index);
        put32(b,a+16,index);
    }
    private static int typed(byte[] b,int p)throws IOException{
        if(u16(b,p)!=8||b[p+2]!=0)throw bad("valor tipado de atributo");
        return b[p+3]&255;
    }
    private static int u16(byte[] b,int p)throws IOException{
        if(p<0||p>b.length-2)throw bad("dato de 16 bits truncado");
        return (b[p]&255)|((b[p+1]&255)<<8);
    }
    private static int i32(byte[] b,int p)throws IOException{
        return u16(b,p)|(u16(b,p+2)<<16);
    }
    private static void put32(byte[] b,int p,int x){
        for(int i=0;i<4;i++)b[p+i]=(byte)(x>>>(8*i));
    }
    private static final class Pair{
        final int a,b,depth;
        Pair(int a,int b,int depth){this.a=a;this.b=b;this.depth=depth;}
        boolean same(Pair other){return a==other.a&&b==other.b&&depth==other.depth;}
    }
    private static final class Chunk{
        final byte[] bytes;
        final int start,end,type,header,size;
        Chunk(byte[] bytes,int start,int limit)throws IOException{
            this.bytes=bytes;this.start=start;
            if(start<0||start>limit-8)throw bad("cabecera de bloque truncada");
            type=u16(bytes,start);header=u16(bytes,start+2);size=i32(bytes,start+4);
            if(header<8||size<header||(size&3)!=0||size>limit-start)throw bad("tamaño de bloque");
            end=start+size;
        }
    }

    private static final class Pool{
        final Chunk chunk;
        final byte[] b;
        final boolean utf8;
        final int flags,count,styles,stringsStart,stylesStart,dataEnd;
        final String[] cache;
        int decodeBudget=LIMIT;
        Pool(Chunk c)throws IOException{
            chunk=c;b=c.bytes;
            if(c.type!=1||c.header!=28)throw bad("tabla de cadenas ausente");
            count=i32(b,c.start+8);styles=i32(b,c.start+12);flags=i32(b,c.start+16);
            stringsStart=i32(b,c.start+20);stylesStart=i32(b,c.start+24);
            utf8=(flags&0x100)!=0;
            if(count<=0||count>32768||styles<0||styles>count||(flags&~0x101)!=0
                    || (long)stringsStart<c.header+4L*(count+styles) || stringsStart>=c.size
                    || (stringsStart&3)!=0 || (stylesStart&3)!=0
                    || (styles==0?stylesStart!=0:stylesStart<=stringsStart||stylesStart>=c.size))
                throw bad("límites de tabla de cadenas");
            dataEnd=c.start+(stylesStart==0?c.size:stylesStart);
            cache=new String[count];
            // Validate each offset and encoding once; repeated offsets reuse the same bytes.
            java.util.Map<Integer,String> offsets=new java.util.HashMap<>();
            for(int i=0;i<count;i++){
                int at=i32(b,c.start+c.header+i*4);
                String decoded=offsets.get(at);
                if(decoded==null){decoded=decode(at);offsets.put(at,decoded);}
                cache[i]=decoded;
            }
            Set<Integer> checkedStyles=new HashSet<>();
            int styleBudget=LIMIT/12;
            for(int i=0;i<styles;i++){
                int off=i32(b,c.start+c.header+4*(count+i));
                if(off==-1||!checkedStyles.add(off))continue;
                if(off<0||(off&3)!=0||off>c.size-stylesStart-4)throw bad("posición de estilos");
                int p=c.start+stylesStart+off;
                for(;;){
                    if(--styleBudget<0||p>c.end-4)throw bad("estilo sin cierre");
                    int name=i32(b,p);if(name==-1)break;
                    if(p>c.end-12)throw bad("estilo truncado");
                    string(name);
                    int from=i32(b,p+4),to=i32(b,p+8);
                    if(from<0||to<from)throw bad("rango de estilo");
                    p+=12;
                }
            }
        }
        String optional(int i)throws IOException{return i==-1?null:string(i);}
        String string(int i)throws IOException{
            if(i<0||i>=count)throw bad("índice de cadena");
            return cache[i];
        }
        private String decode(int offset)throws IOException{
            int start=chunk.start+stringsStart;
            if(offset<0||offset>=dataEnd-start)throw bad("posición de cadena");
            int[] pos={start+offset};
            boolean utf=utf8;
            if(!utf&&(offset&1)!=0)throw bad("alineación UTF-16");
            int units=length(pos,utf),size=utf?length(pos,true):units*2;
            int terminator=utf?1:2;
            if(units<0||units>LIMIT/2||size<0||size>dataEnd-pos[0]-terminator)throw bad("longitud de cadena");
            if(size>decodeBudget)throw bad("tabla de cadenas demasiado grande");
            decodeBudget-=size;
            for(int i=0;i<terminator;i++)if(b[pos[0]+size+i]!=0)throw bad("terminador de cadena");
            try{
                String str=(utf?StandardCharsets.UTF_8:StandardCharsets.UTF_16LE).newDecoder()
                        .onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT)
                        .decode(ByteBuffer.wrap(b,pos[0],size)).toString();
                if(str.length()!=units||str.indexOf(0)>=0)throw bad("longitud de texto");
                return str;
            }catch(CharacterCodingException e){throw bad("codificación de cadena");}
        }
        private int length(int[] pos,boolean utf)throws IOException{
            int p=pos[0],size=utf?1:2;
            if(p>dataEnd-size)throw bad("longitud de cadena truncada");
            int first=utf?b[p]&255:u16(b,p);
            int shift=utf?7:15;
            pos[0]+=size;
            if((first&(1<<shift))==0)return first;
            if(pos[0]>dataEnd-size)throw bad("longitud de cadena truncada");
            int next=utf?b[pos[0]]&255:u16(b,pos[0]);
            pos[0]+=size;
            return ((first&((1<<shift)-1))<<(utf?8:16))|next;
        }
        byte[] extend(String[] additions,int howMany)throws IOException{
            ByteArrayOutputStream data=new ByteArrayOutputStream();
            int[] index=new int[howMany];
            int oldBytes=dataEnd-(chunk.start+stringsStart);
            for(int i=0;i<howMany;i++){
                index[i]=oldBytes+data.size();
                byte[] text=additions[i].getBytes(utf8?StandardCharsets.UTF_8:StandardCharsets.UTF_16LE);
                if(utf8){
                    putLen8(data,additions[i].length());putLen8(data,text.length);
                }else{
                    int len=additions[i].length();
                    data.write(len&255);data.write(len>>>8);
                }
                data.write(text,0,text.length);
                data.write(0);if(!utf8)data.write(0);
            }
            while((data.size()&3)!=0)data.write(0);
            int table=4*howMany,addition=data.size(),p=chunk.start,oldOffsetTable=chunk.header+count*4;
            byte[] result=new byte[chunk.size+table+addition];
            System.arraycopy(b,p,result,0,oldOffsetTable);
            for(int i=0;i<howMany;i++)put32(result,oldOffsetTable+4*i,index[i]);
            int oldEnd=dataEnd-p;
            System.arraycopy(b,p+oldOffsetTable,result,oldOffsetTable+table,oldEnd-oldOffsetTable);
            System.arraycopy(data.toByteArray(),0,result,oldEnd+table,addition);
            System.arraycopy(b,dataEnd,result,oldEnd+table+addition,chunk.end-dataEnd);
            put32(result,4,result.length);put32(result,8,count+howMany);
            put32(result,16,flags&~1); // appending may invalidate SORTED_FLAG
            put32(result,20,stringsStart+table);
            if(stylesStart!=0)put32(result,24,stylesStart+table+addition);
            return result;
        }
        private static void putLen8(ByteArrayOutputStream out,int val)throws IOException{
            if(val<0||val>32767)throw bad("nueva cadena demasiado larga");
            if(val>127)out.write(0x80|(val>>>8));
            out.write(val&255);
        }
    }
}
