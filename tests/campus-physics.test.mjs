import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Vector3 } from '../src/vendor/three-r180.js';
import { createCampusPhysics } from '../src/world/campus-physics.js';
import { createTriangleBVH } from '../src/world/triangle-bvh.js';

function floor(x0, x1, z0, z1, y) { return [x0,y,z0,x0,y,z1,x1,y,z1, x0,y,z0,x1,y,z1,x1,y,z0]; }
const vector = a => new Vector3(...a);
const downward = triangles => { const out=[]; for(let i=0;i<triangles.length;i+=9)out.push(...triangles.slice(i,i+3),...triangles.slice(i+6,i+9),...triangles.slice(i+3,i+6));return out; };
const smallConfig = extra => ({ bounds: { minX: -20, maxX: 20, minZ: -20, maxZ: 20 }, arenaBounds: { minX: -4, maxX: 4, minZ: -4, maxZ: 4 }, navRoutes: [], ...extra });

test('authored support preserves holes, layers, and missing-ground sentinel', () => {
  const p = createCampusPhysics({}, smallConfig({ floorTriangles: [...floor(-4,-1,-4,4,0), ...floor(1,4,-4,4,0), ...floor(-4,-1,-4,4,4)] }));
  assert.equal(p.groundHeight(0, 0, 20), -Infinity);
  assert.equal(p.groundHeight(-2, 0, 2), 0);
  assert.equal(p.groundHeight(-2, 0, 6), 4);
  const pos = vector([0, 0, 0]), vel = vector([0, -4, 0]);
  const result = p.moveCapsule(pos, vel, .1);
  assert.equal(result.onGround, false); assert.ok(pos.y < -.3);
});

test('fast vertical movement lands and hits the underside of an upper slab', () => {
  const p = createCampusPhysics({}, smallConfig({ floorTriangles: [...floor(-5,5,-5,5,0), ...floor(-5,5,-5,5,4)], ceilingTriangles: downward(floor(-5,5,-5,5,3.8)) }));
  let pos = vector([0, 2, 0]), vel = vector([0, -45, 0]);
  assert.equal(p.moveCapsule(pos, vel, .1, .32, 1.8, false).onGround, true); assert.equal(pos.y, 0);
  pos.set(0,0,0); vel.set(0,14.8,0);
  let collided = false;
  for (let i=0;i<30;i++) { vel.y -= 21 / 60; const state = p.moveCapsule(pos,vel,1/60,.32,1.8,false); if (state.hitCeil) { collided=true; break; } }
  assert.equal(collided, true); assert.ok(pos.y <= 2.00001); assert.equal(vel.y,0);
});

test('wall collision keeps tangential movement while preventing tunnelling', () => {
  const p = createCampusPhysics({}, smallConfig({ floorTriangles: floor(-10,10,-10,10,0), colliders: [{minX:1,maxX:1.1,minY:0,maxY:4,minZ:-8,maxZ:8}] }));
  const pos=vector([0,0,0]), vel=vector([35,0,4]);
  const state=p.moveCapsule(pos,vel,.15);
  assert.equal(state.hitWall,true); assert.ok(pos.x<.69); assert.ok(pos.z>.5); assert.equal(vel.x,0);
});

test('ballistic triangles are nearest, double sided, and preserve proxy openings', () => {
  const tris = [2,-2,-2,2,2,-2,2,2,2, 4,-2,-2,4,2,-2,4,2,2];
  const p=createCampusPhysics({},smallConfig({colliders:[{minX:.5,maxX:1,minY:-2,maxY:3,minZ:-3,maxZ:3}]}),{triangles:tris,surfaces:['metal','concrete']});
  assert.equal(p.raycast(vector([0,0,0]),vector([1,0,0]),20).dist,2);
  assert.equal(p.raycast(vector([3,0,0]),vector([-1,0,0]),20).dist,1);
  assert.equal(p.raycast(vector([0,0,-2.5]),vector([1,0,0]),20),null);
  const many=[];for(let i=0;i<2000;i++)many.push(i*2,-1,-1,i*2,1,-1,i*2,1,1);
  const bvh=createTriangleBVH({triangles:many});
  assert.ok(bvh.raycast(vector([-.5,0,0]),vector([1,0,0]),500));
  assert.ok(bvh.stats().lastTriangleTests<100,'ray visits only local BVH leaves');
});

test('navigation never connects a stacked floor or a missing-floor gap', () => {
  const p=createCampusPhysics({},smallConfig({floorTriangles:[...floor(-4,-.5,-4,4,0),...floor(.5,4,-4,4,0),...floor(-4,-.5,-4,4,4)]}));
  p.build();
  assert.equal(p.nav.canReach(vector([-2,0,0]),vector([-2,4,0])),false);
  assert.equal(p.nav.findPath(vector([-2,0,0]),vector([2,0,0])),null);
  assert.ok(p.nav.findPath(vector([-3,0,-2]),vector([-2,0,2]))?.length);
});

const map=JSON.parse(fs.readFileSync(new URL('../public/campus/map.json',import.meta.url)));
const campus=createCampusPhysics({},map);

test('raised plazas, courts, roads and lawns carry the feet at their drawn height', () => {
  // legacy surfaces 0.17-0.4 m above the base slab that once had no support (feet sank into them);
  // tools/map/ground_level.py now draws all of them at the one ground level, 0.46
  const drawn = {
    附属运动硬地: [15.25,.46,-93.25], 南门广场: [5.25,.46,86.75], 北区东西道路: [-7.75,.46,-100.75],
    篮球场南侧步道: [-29.75,.46,21.75], 科技楼北广场: [-36.75,.46,-147.25], 东侧绿廊: [53.75,.46,-93.75], 教学楼前广场: [11.25,.46,32.25],
  };
  for (const [name,[x,y,z]] of Object.entries(drawn)) {
    assert.ok(Math.abs(campus.groundHeight(x,z,y+.3)-y)<.02, `${name}: support ${campus.groundHeight(x,z,y+.3)} under drawn ${y}`);
    const pos=vector([x,y+1,z]),vel=new Vector3();
    for(let i=0;i<60;i++){vel.y-=21/60;campus.moveCapsule(pos,vel,1/60);}
    assert.ok(Math.abs(pos.y-y)<.05, `${name}: feet at ${pos.y}, surface ${y}`);
  }
});
const routes={
  P04:[[-35,.41,-34.6],[-35,4.455,-44],[-33,4.455,-44],[-33,8.5,-35.15],[-30.8,8.5,-35.15],[-30.8,8.5,-44],[-45,8.5,-44]],
  V41east:[[-53,.41,-32.15],[-53,5,-44.34],[-55,5,-44.34]],
  V41west:[[-66.3,.41,-42.1],[-66.3,3.885,-32.2],[-68.3,3.885,-32.2],[-68.3,7.36,-41.55],[-64.25,7.36,-41.55]],
};
function walkRoute(points) {
  const pos=vector(points[0]),vel=new Vector3();let onGround=true;
  for(const target of points.slice(1)) {
    let frames=0;
    while(Math.hypot(target[0]-pos.x,target[2]-pos.z)>.045&&frames++<1500) {
      const dx=target[0]-pos.x,dz=target[2]-pos.z,length=Math.hypot(dx,dz),speed=Math.min(3.5,length*60);
      vel.set(dx/length*speed,vel.y-21/120,dz/length*speed);
      const state=campus.moveCapsule(pos,vel,1/60,.32,1.8,onGround);onGround=state.onGround;vel.y-=21/120;
      assert.ok(pos.y>Math.min(...points.map(p=>p[1]))-.5,`unexpected fall at ${pos.toArray()}`);
    }
    assert.ok(frames<1500,`stuck before ${target}, at ${pos.toArray()}`);
    assert.ok(Math.abs(pos.y-target[1])<.45,`wrong floor near ${target}: ${pos.y}`);
  }
  return pos;
}
for(const[name,route]of Object.entries(routes))test(`real ${name} stairs allow ascent and descent`,()=>{
  const up=walkRoute(route),down=walkRoute([...route].reverse());
  assert.ok(Math.abs(up.y-route.at(-1)[1])<.1);assert.ok(Math.abs(down.y-route[0][1])<.1);
});
test('the street stair of a bunker entrance retains support down to the landing before its gate',()=>{
  const pos=vector([-29.724,.41,14]),vel=new Vector3();let grounded=true,blocked=0;
  function advance(seconds, direction) {
    for(let i=0;i<Math.round(seconds*60);i++) {
      vel.set(-.232*3.5*direction,vel.y-21/120,-.972*3.5*direction);
      const state=campus.moveCapsule(pos,vel,1/60,.32,1.8,grounded);grounded=state.onGround;vel.y-=21/120;
      blocked+=Number(state.hitWall);assert.ok(pos.y>-3.7,`underground floor lost at ${pos.toArray()}`);
    }
  }
  advance(3,1);assert.ok(pos.y>-1.85&&pos.y<-1.45,`intermediate landing ${pos.y}`);
  // UG01, one of the four entrances left (the walk used to be UG03's, 11.4 m west and 48 m north, now
  // closed): straight-line movement ends at the far wall of the landing in front of the gate
  advance(4,1);assert.ok(pos.z<-4.5&&pos.z>-7,`shaft landing ${pos.z}`);assert.ok(blocked>0);assert.ok(Math.abs(pos.y+3.6)<.06);assert.equal(grounded,true);
  advance(5.5,-1);assert.ok(pos.z>12);assert.ok(pos.y>.25&&pos.y<.7);assert.equal(grounded,true);
});
test('real layered navigation finds P04 and V41 stair routes in both directions',()=>{
  campus.build();
  for(const[name,route]of Object.entries(routes))for(const points of[route,[...route].reverse()]){
    const path=campus.nav.findPath(vector(points[0]),vector(points.at(-1)));
    assert.ok(path?.length,`${name} has no path from ${points[0]} to ${points.at(-1)}`);
    assert.ok(Math.abs(path.at(-1).y-points.at(-1)[1])<.2);
    assert.ok(path.some(p=>p.y>2),'path retains upper stair heights');
  }
});
