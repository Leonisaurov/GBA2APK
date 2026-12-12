"""Stage opt-in observer on a disposable copy of the real Player Activity only."""
import pathlib
import sys

target, root = (pathlib.Path(arg).resolve() for arg in sys.argv[1:])
if root not in target.parents or not (root / ".ephemeral-reader-activity").is_file():
    raise SystemExit("Refusing to stage Reader instrumentation outside a lab")
s = target.read_text()


def inject(anchor, replacement):
    global s
    if s.count(anchor) != 1:
        raise SystemExit("Review moved Player Activity seam: " + anchor)
    s = s.replace(anchor, replacement)


mark = "    private final Object bitmapLock=new Object();"
inject(mark, mark + """
    // Isolated instrumented Player package only, never compiled in production.
    private static native boolean labNativeScan(long core);
    private static native boolean labNativeOffer(long core,byte[] bytes);
    private EReaderImportOwner labReaderImport;
    private EReaderPlayerBoundary labReaderBoundary;
    private volatile int labReaderNativeOffers,labReaderNativeSuccess;
    private volatile boolean labReaderCoreClosed;
    int labReaderNativeOffers(){return labReaderNativeOffers;}
    int labReaderNativeSuccess(){return labReaderNativeSuccess;}
    boolean labReaderCoreClosed(){return labReaderCoreClosed;}
    EReaderImportOwner.State labReaderImportState(){return labReaderImport.state();}
    boolean labReaderStartRead(EReaderImportOwner.Open source,java.util.concurrent.Executor executor){
        if(!active||closed||labReaderFrames<2||!labReaderBoundary.mayOpen())return false;
        long token=labReaderImport.beginPicker();
        if(!labReaderBoundary.opened(token)){labReaderImport.cancel(token);return false;}
        labReaderImport.selected(token,Thread.currentThread(),source,executor);
        return true;
    }
    private volatile int labReaderFrames;
    private volatile int labReaderResult;
    int labReaderFrames(){return labReaderFrames;}
    int labReaderResult(){return labReaderResult;}
    boolean labReaderExercise(){
        if(!active||closed||labReaderFrames<2||labReaderResult!=0)return false;
        labReaderResult=-2;
        if(queue.post(()->{
            if(!active||closed||core==0||cable.running()){
                labReaderResult=-1;return;
            }
            labReaderResult=labNativeScan(core)?1:-1;
        }))return true;
        labReaderResult=-1;
        return false;
    }
""")
mark = '            if(frame==DirectLinkOwner.SOLO)frame=nativeFrame(core,keys,pixels);'
inject(mark, '            if(frame==DirectLinkOwner.SOLO){frame=nativeFrame(core,keys,pixels);if(frame>=0)++labReaderFrames;}')
inject("        queue=new Handler(owner.getLooper());",
       "        queue=new Handler(owner.getLooper());\n"
       "        labReaderImport=new EReaderImportOwner(owner);\n"
       "        labReaderBoundary=new EReaderPlayerBoundary(labReaderImport);")
inject("            motion.ownerFrame(core);\n            final int keys=input.frame();",
       "            labReaderBoundary.drain(bytes->{++labReaderNativeOffers;boolean ok=labNativeOffer(core,bytes);if(ok)++labReaderNativeSuccess;return ok;});\n"
       "            motion.ownerFrame(core);\n            final int keys=input.frame();")
inject("        super.onResume();", "        super.onResume();\n        labReaderBoundary.foreground(true);")
inject("    @Override public void onPause(){",
       "    @Override public void onPause(){\n        labReaderBoundary.foreground(false);")
inject("    @Override public void onDestroy(){",
       "    @Override public void onDestroy(){\n        labReaderBoundary.close();")
inject("if(core!=0)nativeClose(core);core=0;owner.quitSafely();",
       "if(core!=0)nativeClose(core);core=0;labReaderCoreClosed=true;owner.quitSafely();")
target.write_text(s)
