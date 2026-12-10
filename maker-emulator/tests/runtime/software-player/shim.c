#include <SDL.h>
#include <stdio.h>
#include <stdarg.h>
#include <stdlib.h>
#include <stdbool.h>
void* SDL_AndroidGetJNIEnv(void) {return NULL;}
void* SDL_AndroidGetActivity(void) {return NULL;}
const char* SDL_AndroidGetInternalStoragePath(void) {return getenv("GBA_MAKER_TEST_HOME");}
const char* SDL_AndroidGetExternalStoragePath(void) {return SDL_AndroidGetInternalStoragePath();}
int __android_log_print(int priority, const char* tag, const char* fmt, ...) {
    (void)priority;
    fprintf(stderr,"%s: ",tag);
    va_list ap;
    va_start(ap,fmt);
    vfprintf(stderr,fmt,ap);
    va_end(ap);
    fputc('\n',stderr);
    return 0;
}
void __real_SDL_RenderPresent(SDL_Renderer*);
static unsigned rendered;
void __wrap_SDL_RenderPresent(SDL_Renderer* renderer) {
    ++rendered;
    if (rendered > 2) {
        int w=0,h=0;
        if(SDL_GetRendererOutputSize(renderer,&w,&h)!=0 || w<240 || h<160) exit(3);
        Uint8 pixel[4], overlay[4], row[4];
        SDL_Rect mid={w/4,h/2,1,1};
        SDL_Rect top={w/2,9,1,1};
        SDL_Rect settings={w/2-90,57,1,1};
        if(SDL_RenderReadPixels(renderer,&mid,SDL_PIXELFORMAT_RGBA32,pixel,4)||
           SDL_RenderReadPixels(renderer,&top,SDL_PIXELFORMAT_RGBA32,overlay,4)||
           SDL_RenderReadPixels(renderer,&settings,SDL_PIXELFORMAT_RGBA32,row,4)) exit(4);
        if(pixel[0]!=255||pixel[1]||pixel[2]) {
            fprintf(stderr,"pixel [%u,%u,%u] w=%d h=%d\n",pixel[0],pixel[1],pixel[2],w,h);
            exit(5);
        }
        if(!overlay[0]&&!overlay[1]&&!overlay[2]) {
            fprintf(stderr,"unexpected black overlay at %d,9\n",w/2);
            exit(6);
        }
        bool should_show=rendered>8&&rendered<=13;
        bool row_visible=row[0]!=255||row[1]||row[2];
        if (should_show!=row_visible) {
            fprintf(stderr,"unexpected menu row RGB %u %u %u at frame %u\n",row[0],row[1],row[2],rendered);
            exit(8);
        }
        fprintf(stderr,"frame %u red (%u,%u,%u), visible overlay (%u,%u,%u)\n",
           rendered,pixel[0],pixel[1],pixel[2],overlay[0],overlay[1],overlay[2]);
    }
    __real_SDL_RenderPresent(renderer);
    if (rendered==8 || rendered==13) {
        int w,h; SDL_GetRendererOutputSize(renderer,&w,&h);
        SDL_Event touch={0}; touch.type=SDL_FINGERDOWN; touch.tfinger.x=.5f; touch.tfinger.y=18.f/h;
        if (SDL_PushEvent(&touch)!=1) exit(9);
        touch.type=SDL_FINGERUP;
        if (SDL_PushEvent(&touch)!=1) exit(9);
    }
    if (rendered==16) {
        SDL_Event q={0};
        q.type=SDL_QUIT;
        if(SDL_PushEvent(&q)!=1) exit(7);
    }
}
