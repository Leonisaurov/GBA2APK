#ifndef MAKER_DIRECT_H
#define MAKER_DIRECT_H
#include <stdint.h>
enum { DIRECT_W=240, DIRECT_H=160, DIRECT_PIXELS=DIRECT_W*DIRECT_H };
struct Direct;
int direct_motion_kind(struct Direct *d);
int direct_motion_submit(struct Direct *d, int x, int y, int z);
struct Direct *direct_open(const char *path, const char **error);
uint32_t direct_frame(struct Direct *d, uint32_t keys, uint32_t *argb);
// Operations share the direct_frame owner; no concurrent calls on a Direct.
enum { DIRECT_SAVE_QUICK=-1, DIRECT_SAVE_AUTO=0, DIRECT_SAVE_SLOT_COUNT=5 };
enum DirectStateResult {
    DIRECT_STATE_OK=0, DIRECT_STATE_MISSING=1, DIRECT_STATE_INVALID=2,
    DIRECT_STATE_IO=3, DIRECT_STATE_INCOMPATIBLE=4, DIRECT_STATE_LINK_ACTIVE=5
};
int direct_save(struct Direct *d, int slot);
int direct_load(struct Direct *d, int slot);
#include <stddef.h>
#include <stdbool.h>
enum { DIRECT_PCM_RATE=32768, DIRECT_PCM_CHANNELS=2, DIRECT_PCM_FRAMES=640 };
void direct_audio_enable(struct Direct *d, bool enabled);
size_t direct_audio_take(struct Direct *d, int16_t *interleaved_lr, size_t capacity_frames);
enum { DIRECT_CHEAT_SLOTS=16 };
enum DirectCheatPreview { DIRECT_CHEAT_SYNTAX=-10,DIRECT_CHEAT_PATCH=-11,
    DIRECT_CHEAT_INCOMPLETE=-12,DIRECT_CHEAT_OUTSIDE_RAM=-13,DIRECT_CHEAT_LIMIT=-14,
    DIRECT_CHEAT_OPERATION=-15,DIRECT_CHEAT_CONDITIONAL=-16,DIRECT_CHEAT_NO_WRITES=-17 };
/* Only index -1 with enable=false returns specific preview reasons. */
int direct_cheat_set(struct Direct *d,int index,int format,const char *normalized,bool enabled);
void direct_cheat_lock(struct Direct *d,bool locked);
/* Called on the same owner as direct_frame. -1 if unavailable/invalid. */
int direct_solar_level(struct Direct *d);
int direct_solar_set(struct Direct *d, int level);
/* Cartridge rumble only; all calls must execute on the core owner. */
bool direct_rumble_supported(struct Direct *d);
void direct_rumble_enable(struct Direct *d, bool enabled);
int direct_rumble_strength(struct Direct *d);
/* Snapshot battery bytes only. Owner thread; release bytes with free(). */
enum DirectBatteryResult {DIRECT_BATTERY_OK=0,DIRECT_BATTERY_EMPTY=1,DIRECT_BATTERY_BUSY=2,DIRECT_BATTERY_ERROR=3};
int direct_battery_snapshot(struct Direct *d,uint8_t **bytes,size_t *size);
void direct_close(struct Direct *d);
#endif
