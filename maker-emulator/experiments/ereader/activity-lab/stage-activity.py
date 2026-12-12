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
target.write_text(s)
