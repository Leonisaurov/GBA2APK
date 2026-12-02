package com.gba2apk.game;

/** Only two observed coefficients; the remaining payload has no inferred fields. */
final class TypedPreset {
    static final int FIRST = 0x1a4, END = 0x1c8;
    interface Words {
        int read(int address);
        void write(int address, int value);
    }
    final int fullMaskCountSquaredWeight;
    final int columnMetricWeight;
    private final int[] opaqueWords;

    TypedPreset(int fullMaskCountSquaredWeight, int columnMetricWeight, int[] opaqueWords) {
        if (opaqueWords.length != 7) throw new IllegalArgumentException("expected seven opaque words");
        this.fullMaskCountSquaredWeight = fullMaskCountSquaredWeight;
        this.columnMetricWeight = columnMetricWeight;
        this.opaqueWords = opaqueWords.clone();
    }

    /** Seeds an instance once per invocation; read access never uses these defaults. */
    void initialize(Live inst) {
        inst.words.write(inst.base+FIRST, fullMaskCountSquaredWeight);
        inst.words.write(inst.base+FIRST+4, columnMetricWeight);
        for (int i=0;i<opaqueWords.length;i++) inst.words.write(inst.base+FIRST+8+4*i,opaqueWords[i]);
    }

    static final class Live {
        private final Words words;
        private final int base;

        Live(Words words, int base) {
            if ((base&3)!=0 || base<0x02000000 || base>0x02040000-END)
                throw new IllegalArgumentException("invalid EWRAM instance range");
            this.words = java.util.Objects.requireNonNull(words);
            this.base = base;
        }
        int fullMaskCountSquaredWeight() { return words.read(base+FIRST); }
        int columnMetricWeight() { return words.read(base+FIRST+4); }
        int opaque(int index) {
            if (index<0 || index>=7) throw new IndexOutOfBoundsException("opaque word");
            return words.read(base+FIRST+8+4*index);
        }
        int evaluate(int fullMaskCountSquared, int columnMetric) {
            return fullMaskCountSquaredWeight()*fullMaskCountSquared + columnMetricWeight()*columnMetric;
        }
    }
}
