    private void biosMidiKey2Freq(){
        int wave=R[0],key=R[1],fine=R[2];
        // Only canonical RAM with both leading words in range. A translated ROM-backed wave
        // needs its own resource ownership; do not fall through to cartridge I/O.
        if((wave&3)!=0||!((wave>=0x02000000&&wave<=0x0203fff8)||
                           (wave>=0x03000000&&wave<=0x03007df8))||
                key<0||key>127||fine<0||fine>255){
            unsupported("BIOS MidiKey2Freq: cabecera WRAM o tono fuera de rango");
            return;
        }
        // The HLE shape uses single-precision scale and quotient. Round a
        // portable StrictMath power to float; a host exp2f may differ by one
        // scale ULP. The bounded key keeps the unsigned input quotient in int.
        float exponent=(180f-key-fine/256f)/12f;
        float scale=(float)StrictMath.pow(2.0,exponent);
        R[0]=(int)((float)Integer.toUnsignedLong(rw(wave+4))/scale);
    }
