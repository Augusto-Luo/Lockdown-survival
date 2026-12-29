// Light inside rooms.
//
// The sun's shadow over the whole map (src/render/map-light.js) keeps the sun out of a room or lets it
// in through a door like anywhere else. What a room adds, in the listed rooms only: the evening sky's
// reflection is held back in there (a deck under a roof does not mirror the sunset), and a room may say
// how much daylight it gets (`daylight`): `fill` multiplies the sky's soft light in there (what floors
// and walls hand on), `openings` are its windows, doors and skylights, each throwing the sky's light
// into the room, less with distance and with the angle it falls at. No lamps.
const FACES = { west: [0, 1], east: [0, -1], floor: [1, 1], top: [1, -1], north: [2, 1], south: [2, -1] };
const DAYLIGHT = [0.84, 0.94, 1.05]; // an overcast sky's white, a little cold

export function createRoomSun({ THREE, rooms }) {
  // a box around all of them, to leave early
  const bounds = new THREE.Box3(),
    corner = new THREE.Vector3();
  for (const room of rooms) {
    const n = Math.hypot(...room.along),
      ax = room.along[0] / n,
      az = room.along[1] / n;
    for (const x of room.x)
      for (const z of room.z)
        for (const y of room.y)
          bounds.expandByPoint(corner.set(room.at[0] + ax * x - az * z, y, room.at[1] + az * x + ax * z));
  }

  // openings of all rooms in one list; a room knows its first and the one after its last
  const openings = [],
    span = [];
  for (const room of rooms) {
    const first = openings.length;
    for (const o of room.daylight?.openings || []) {
      const [axis, into] = FACES[o.face],
        across = [0, 1, 2].filter((i) => i !== axis),
        at = [0, 0, 0],
        half = [0, 0, 0],
        way = [0, 0, 0];
      at[axis] = o.at;
      way[axis] = into;
      [o.u, o.v].forEach(([a, b], i) => {
        at[across[i]] = (a + b) / 2;
        half[across[i]] = (b - a) / 2;
      });
      openings.push({ at: new THREE.Vector4(...at, o.gain ?? 1), half: new THREE.Vector3(...half), way: new THREE.Vector3(...way) });
    }
    span.push(new THREE.Vector4(first, openings.length, room.daylight?.fill ?? 1, room.daylight?.soft ?? 0));
  }
  if (!openings.length) openings.push({ at: new THREE.Vector4(), half: new THREE.Vector3(), way: new THREE.Vector3() });

  const uniforms = {
    cwDaySpan: { value: span }, // first opening, end, fill, metres over which an open-sided room fades out
    cwDayAt: { value: openings.map((o) => o.at) },
    cwDayHalf: { value: openings.map((o) => o.half) },
    cwDayWay: { value: openings.map((o) => o.way) },
    cwDayTint: { value: new THREE.Vector3(...DAYLIGHT) },
    cwDayDusk: { value: new THREE.Vector2(0, 1) }, // how far each room's `fill` gives way to one for all (src/render/dusk.js)
    cwRoomLo: { value: bounds.min },
    cwRoomHi: { value: bounds.max },
    cwRoomFrame: {
      value: rooms.map((r) => {
        const n = Math.hypot(...r.along);
        return new THREE.Vector4(r.at[0], r.at[1], r.along[0] / n, r.along[1] / n);
      }),
    },
    cwRoomPlan: { value: rooms.map((r) => new THREE.Vector4(r.x[0], r.x[1], r.z[0], r.z[1])) },
    cwRoomRise: { value: rooms.map((r) => new THREE.Vector2(...r.y)) },
  };

  const glsl = `
    uniform vec3 cwRoomLo,cwRoomHi;
    uniform vec4 cwRoomFrame[${rooms.length}],cwRoomPlan[${rooms.length}];uniform vec2 cwRoomRise[${rooms.length}];
    uniform vec4 cwDaySpan[${rooms.length}],cwDayAt[${openings.length}];uniform vec3 cwDayHalf[${openings.length}],cwDayWay[${openings.length}],cwDayTint;uniform vec2 cwDayDusk;
    float cwDayFill=1.,cwIndoors=0.;vec3 cwDay=vec3(0.); // set by cwRoom
    int cwRoomOf(vec3 p){
      if(any(lessThan(p,cwRoomLo))||any(greaterThan(p,cwRoomHi)))return -1;
      for(int i=0;i<${rooms.length};i++){
        vec4 f=cwRoomFrame[i],b=cwRoomPlan[i];vec2 d=p.xz-f.xy;
        vec2 q=vec2(dot(d,f.zw),d.y*f.z-d.x*f.w);
        if(p.y>cwRoomRise[i].x&&p.y<cwRoomRise[i].y&&q.x>b.x&&q.x<b.y&&q.y>b.z&&q.y<b.w)return i;
      }
      return -1;
    }
    void cwDaylight(int room,vec3 p,vec3 n){
      vec4 f=cwRoomFrame[room],span=cwDaySpan[room],b=cwRoomPlan[room];vec2 d=p.xz-f.xy;
      vec3 q=vec3(dot(d,f.zw),p.y,d.y*f.z-d.x*f.w),m=vec3(dot(n.xz,f.zw),n.y,n.z*f.z-n.x*f.w);
      float edge=min(min(q.x-b.x,b.y-q.x),min(q.z-b.z,b.w-q.z)),w=span.w>0.?smoothstep(0.,span.w,edge):1.,sum=0.;
      for(int i=int(span.x);i<int(span.y);i++){
        // toward the nearest part of the opening; its size counts for no more than it fills of the view
        vec3 h=cwDayHalf[i],l=clamp(q,cwDayAt[i].xyz-h*.7,cwDayAt[i].xyz+h*.7)-q;
        float r2=dot(l,l)+.2,r=sqrt(r2);l/=r;
        vec3 k=min(h*2.,vec3(r*2.));
        float area=k.x*k.y+k.y*k.z+k.z*k.x;
        sum+=cwDayAt[i].w*max(dot(m,l)*.65+.35,0.)*max(-dot(l,cwDayWay[i]),0.)*area/(area+3.1416*r2);
      }
      cwDayFill=mix(1.,mix(span.z,cwDayDusk.y,cwDayDusk.x),w);
      cwDay=cwDayTint*sum*w;
    }
    void cwRoom(vec3 p,vec3 n){
      int room=cwRoomOf(p);
      if(room<0)return;
      cwIndoors=1.;
      cwDaylight(room,p,n);
    }`;

  return {
    uniforms,
    glsl,
  };
}
