package app.gbamaker.maker;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RectF;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Arrays;

/** Converts optional user artwork into pixels for the generated APK launcher. */
public final class GameArtwork {
    private static final int SIZE = TemplateApk.ICON_SIZE;
    private static final int MAX_INPUT_BYTES = 8 * 1024 * 1024;
    private static final int MAX_DIMENSION = 16384;
    private static final long MAX_SOURCE_PIXELS = 64L * 1024 * 1024;
    private static final int MAX_DECODED_EDGE = 512;

    private GameArtwork() {}

    /**
     * Reads a bounded SAF stream once, decodes a sampled image, and fits it to
     * a square without stretching or clipping. No original bytes or metadata
     * go into the APK. Caller keeps ownership of the stream.
     */
    public static byte[] fromImage(InputStream source) throws IOException {
        if (source == null) throw new IOException("Unable to open the selected image");
        byte[] original = readArtwork(source);
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(original, 0, original.length, bounds);
        if (bounds.outWidth < 1 || bounds.outHeight < 1 || bounds.outWidth > MAX_DIMENSION
                || bounds.outHeight > MAX_DIMENSION
                || (long) bounds.outWidth * bounds.outHeight > MAX_SOURCE_PIXELS)
            throw new IOException("Unsupported image or artwork dimensions are too large");
        int edge = Math.max(bounds.outWidth, bounds.outHeight);
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inSampleSize = 1;
        options.inPreferredConfig = Bitmap.Config.ARGB_8888;
        options.inScaled = false;
        while (options.inSampleSize * MAX_DECODED_EDGE < edge) options.inSampleSize *= 2;
        Bitmap decoded = BitmapFactory.decodeByteArray(original, 0, original.length, options);
        if (decoded == null) throw new IOException("Unable to decode the selected image");
        try {
            if (decoded.getWidth() > MAX_DECODED_EDGE || decoded.getHeight() > MAX_DECODED_EDGE)
                throw new IOException("Artwork decoder exceeded sampled dimensions");
            Bitmap square = Bitmap.createBitmap(SIZE, SIZE, Bitmap.Config.ARGB_8888);
            try {
                float scale = SIZE / (float) Math.max(decoded.getWidth(), decoded.getHeight());
                float width = decoded.getWidth() * scale, height = decoded.getHeight() * scale;
                RectF fit = new RectF((SIZE-width)/2, (SIZE-height)/2, (SIZE+width)/2, (SIZE+height)/2);
                new Canvas(square).drawBitmap(decoded, null, fit, new Paint(Paint.FILTER_BITMAP_FLAG));
                return png(square);
            } finally {
                square.recycle();
            }
        } finally {
            decoded.recycle();
        }
    }

    /** Original deterministic offline icon based on the label; no network needed. */
    public static byte[] titleIcon(String title) throws IOException {
        String letters=java.text.Normalizer.normalize(title,java.text.Normalizer.Form.NFD)
                .toUpperCase(java.util.Locale.ROOT).replaceAll("[^A-Z0-9]","");
        if(letters.isEmpty())return defaultIcon();
        letters=letters.substring(0,Math.min(2,letters.length()));
        int[] palette={0xff427a87,0xff9c4265,0xff6559af,0xff3b765a,0xffa15131};
        Bitmap image=Bitmap.createBitmap(SIZE,SIZE,Bitmap.Config.ARGB_8888);
        try{
            Canvas canvas=new Canvas(image);
            Paint brush=new Paint();
            int color=palette[(title.hashCode()&Integer.MAX_VALUE)%palette.length];
            canvas.drawColor(0xff182432);
            brush.setColor(color);
            canvas.drawRect(16,16,SIZE-16,SIZE-16,brush);
            brush.setColor(0xff182432);
            canvas.drawRect(32,48,SIZE-32,SIZE-48,brush);
            Bitmap pixel=Bitmap.createBitmap(24,14,Bitmap.Config.ARGB_8888);
            try{
                Paint text=new Paint();
                text.setColor(0xfff8f4dd);
                text.setTypeface(android.graphics.Typeface.create(android.graphics.Typeface.MONOSPACE,android.graphics.Typeface.BOLD));
                text.setTextSize(11);
                text.setTextAlign(Paint.Align.CENTER);
                new Canvas(pixel).drawText(letters,12,11,text);
                canvas.drawBitmap(pixel,null,new RectF(32,64,SIZE-32,SIZE-56),brush);
            }finally{pixel.recycle();}
            return png(image);
        }finally{image.recycle();}
    }

    /** Original generic handheld illustration, independent of any game's branding. */
    public static byte[] defaultIcon() throws IOException {
        Bitmap image = Bitmap.createBitmap(SIZE, SIZE, Bitmap.Config.ARGB_8888);
        try {
            Canvas canvas = new Canvas(image);
            Paint brush = new Paint(Paint.ANTI_ALIAS_FLAG);
            rounded(canvas, brush, 3, 3, 189, 189, 43, 0xff102335);
            rounded(canvas, brush, 20, 46, 172, 150, 24, 0xfff0daaa);
            rounded(canvas, brush, 53, 68, 136, 127, 12, 0xff102335);
            rounded(canvas, brush, 61, 76, 128, 119, 7, 0xff7fddd2);
            rounded(canvas, brush, 28, 94, 49, 101, 2, 0xff263f55);
            rounded(canvas, brush, 35, 87, 42, 108, 2, 0xff263f55);
            brush.setColor(0xffe45d63);
            canvas.drawCircle(148, 103, 6, brush);
            canvas.drawCircle(160, 90, 6, brush);
            brush.setColor(Color.WHITE);
            canvas.drawCircle(72, 85, 2, brush);
            return png(image);
        } finally {
            image.recycle();
        }
    }

    private static void rounded(Canvas canvas, Paint brush, int l, int t, int r, int b, int radius, int color) {
        brush.setColor(color);
        canvas.drawRoundRect(l, t, r, b, radius, radius, brush);
    }

    private static byte[] png(Bitmap image) throws IOException {
        ByteArrayOutputStream stream = new ByteArrayOutputStream();
        if (!image.compress(Bitmap.CompressFormat.PNG, 100, stream))
            throw new IOException("Unable to create the launcher PNG");
        byte[] output = stream.toByteArray();
        TemplateApk.verifyIcon(output);
        return output;
    }

    private static byte[] readArtwork(InputStream input) throws IOException {
        byte[] bytes = new byte[32768];
        int size = 0;
        while (size < MAX_INPUT_BYTES) {
            if (size == bytes.length) bytes = Arrays.copyOf(bytes, Math.min(bytes.length * 2, MAX_INPUT_BYTES));
            int n = input.read(bytes, size, bytes.length-size);
            if (n < 0) break;
            if (n == 0) {
                int b = input.read();
                if (b < 0) break;
                bytes[size++] = (byte)b;
            } else size += n;
        }
        if (size == MAX_INPUT_BYTES && input.read() != -1)
            throw new IOException("Artwork exceeds the 8 MiB input limit");
        if (size == 0) throw new IOException("The selected image is empty");
        return size == bytes.length ? bytes : Arrays.copyOf(bytes, size);
    }
}
