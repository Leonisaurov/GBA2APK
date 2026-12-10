#ifndef MAKER_DIRECT_MOTION_H
#define MAKER_DIRECT_MOTION_H
#include <mgba/core/core.h>
enum { DIRECT_MOTION_TILT=1, DIRECT_MOTION_GYRO=2, DIRECT_MOTION_MAX=384 };
struct DirectMotion {
    /* First member: callback pointer can recover the per-instance sample. */
    struct mRotationSource source;
    int32_t x,y,z;
    int kind;
};
#include <mgba/gba/interface.h>
#include <mgba/internal/gba/gba.h>

static int32_t tilt_x(struct mRotationSource *s){return ((struct DirectMotion *)s)->x;}
static int32_t tilt_y(struct mRotationSource *s){return ((struct DirectMotion *)s)->y;}
static int32_t gyro_z(struct mRotationSource *s){return ((struct DirectMotion *)s)->z;}
static void direct_motion_bind(struct DirectMotion *m,struct mCore *c){
    const unsigned hw=((const struct GBA *)c->board)->memory.hw.devices;
    m->kind=(hw&HW_TILT?DIRECT_MOTION_TILT:0)|(hw&HW_GYRO?DIRECT_MOTION_GYRO:0);
    if(m->kind){
        m->source.readTiltX=tilt_x;
        m->source.readTiltY=tilt_y;
        m->source.readGyroZ=gyro_z;
        c->setPeripheral(c,mPERIPH_ROTATION,&m->source);
    }
}
static int valid(int v){return v>=-DIRECT_MOTION_MAX && v<=DIRECT_MOTION_MAX;}
static int direct_motion_inputs(struct DirectMotion *m,int x,int y,int z){
    if(!m || !m->kind || !valid(x) || !valid(y) || !valid(z))return -1;
    m->x=(m->kind&DIRECT_MOTION_TILT)?x*4194304:0;
    m->y=(m->kind&DIRECT_MOTION_TILT)?y*4194304:0;
    m->z=(m->kind&DIRECT_MOTION_GYRO)?z*2097152:0;
    return m->kind;
}
#endif
