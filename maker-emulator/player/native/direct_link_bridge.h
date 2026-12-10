#ifndef MAKER_DIRECT_LINK_BRIDGE_H
#define MAKER_DIRECT_LINK_BRIDGE_H
#include "direct.h"
#include "direct_link.h"
/* This facade is internal to the enabled Android build and host harness.
 * The same owner as the ordinary Direct APIs owns this entire facade. */
enum { DIRECT_LINK_BEGIN_FAILED=0, DIRECT_LINK_BEGIN_OK=1, DIRECT_LINK_BEGIN_CHEATS=-1 };
int direct_link_begin_game(struct Direct *d,uint64_t generation,unsigned role);
bool direct_link_game_multi(const struct Direct *d);
bool direct_link_game_peer(struct Direct *d,uint64_t gen,bool multi);
enum DirectLinkSlice direct_link_game_work(struct Direct *d,uint32_t keys,unsigned steps,uint32_t *frame);
void direct_link_game_pixels(const struct Direct *d,uint32_t *argb);
unsigned direct_link_game_transfer(const struct Direct *d);
bool direct_link_game_take(struct Direct *d,struct DirectLinkEvent *out);
enum DirectLinkReceived direct_link_game_accept(struct Direct *d,const struct DirectLinkEvent *event);
void direct_link_end_game(struct Direct *d);
#endif
