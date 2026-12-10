#include <assert.h>
#include <math.h>
#include <unistd.h>

const char* SDL_AndroidGetExternalStoragePath(void);
const char* SDL_AndroidGetInternalStoragePath(void);

#include "android-ui.c"

static int width=1280,height=720, downs, ups;
static const char* pref;

void SDL_GetWindowSize(SDL_Window *win,int *w,int *h) {
	assert(win != NULL);
	*w=width;*h=height;
}
char *SDL_GetPrefPath(const char *org,const char *app) {
	assert(strcmp(org,"GBA2APK")==0 && strcmp(app,"Player")==0);
	return strdup(pref);
}
void SDL_free(void *p) { free(p); }
void *SDL_memset(void *p,int c,size_t n) { return memset(p,c,n); }
SDL_Scancode SDL_GetScancodeFromKey(SDL_Keycode key) { return key; }
int SDL_PushEvent(SDL_Event *e) {
	assert(e->type==SDL_KEYDOWN || e->type==SDL_KEYUP);
	if(e->type==SDL_KEYDOWN)downs++;else ups++;
	return 1;
}

static void tap(Uint32 type,Sint64 id,SDL_Rect r) {
	SDL_Event event={0};
	event.type=type;event.tfinger.fingerId=id;
	event.tfinger.x=(r.x+r.w/2+0.25f)/width;
	event.tfinger.y=(r.y+r.h/2+0.25f)/height;
	mAndroidOverlayHandleEvent(&event);
}

int main(int argc,char **argv) {
	assert(argc==2);
	pref=argv[1];
	mAndroidOverlaySetWindow((SDL_Window*)1);
	assert(overlay.size==1 && overlay.opacity==1 && overlay.position==0);
	struct OverlayButton initial[10], varied[10];
	assert(_layout(initial)==10);
	tap(SDL_FINGERDOWN,0,initial[0].rect);
	tap(SDL_FINGERDOWN,4,initial[0].rect);
	assert(downs==1 && ups==0); // zero is a valid pointer id; same button shares key
	tap(SDL_FINGERUP,0,initial[0].rect);
	assert(downs==1 && ups==0);
	tap(SDL_FINGERDOWN,5,initial[4].rect);
	assert(downs==2 && ups==0);
	tap(SDL_FINGERDOWN,6,_menuToggle(width));
	assert(downs==2 && ups==2 && overlay.menu);
	tap(SDL_FINGERDOWN,7,_menuRow(0,width,height));
	tap(SDL_FINGERDOWN,7,_menuRow(1,width,height));
	tap(SDL_FINGERDOWN,7,_menuRow(2,width,height));
	assert(overlay.size==2 && overlay.opacity==2 && overlay.position==1);
	overlay.size=overlay.opacity=overlay.position=0;
	_readOverlaySettings();
	assert(overlay.size==2 && overlay.opacity==2 && overlay.position==1);
	tap(SDL_FINGERDOWN,7,_menuRow(3,width,height));
	assert(overlay.hidden);
	tap(SDL_FINGERDOWN,7,_menuRow(3,width,height));
	assert(!overlay.hidden);
	tap(SDL_FINGERDOWN,7,_menuRow(4,width,height));
	assert(!overlay.menu);
	assert(_layout(varied)==10);
	assert(varied[0].rect.y<initial[0].rect.y && varied[0].rect.w>initial[0].rect.w);
	tap(SDL_FINGERDOWN,0,varied[2].rect);
	const SDL_Event focus={.window={.type=SDL_WINDOWEVENT,.event=SDL_WINDOWEVENT_FOCUS_LOST}};
	mAndroidOverlayHandleEvent(&focus);
	assert(downs==3 && ups==3);
	for(int i=0;i<4;i++) {
		const int sizes[][2]={{320,320},{320,1024},{1280,720},{2400,1080}};
		width=sizes[i][0];height=sizes[i][1];
		for(int scale=0;scale<3;scale++)for(int pos=0;pos<2;pos++){
			overlay.size=scale;overlay.position=pos;
			assert(_layout(varied)==10);
			for(int b=0;b<10;b++) {
				const SDL_Rect r=varied[b].rect;
				assert(r.x>=0 && r.y>=0 && r.x+r.w<=width && r.y+r.h<=height);
				for(int a=0;a<b;a++) {
					const SDL_Rect q=varied[a].rect;
                    if(!(r.x>=q.x+q.w || q.x>=r.x+r.w || r.y>=q.y+q.h || q.y>=r.y+r.h))fprintf(stderr,"overlap %dx%d %d,%d labels %s %s\n",width,height,scale,pos,varied[a].label,varied[b].label);
					assert(r.x>=q.x+q.w || q.x>=r.x+r.w || r.y>=q.y+q.h || q.y>=r.y+r.h);
				}
			}
		}
	}
	puts("PASS touch menu geometry, hit zones, persisted presets, multi-touch and focus reset");
}
