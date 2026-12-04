import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3 } from '../src/vendor/three-r180.js';
import { createPlayer } from '../src/player/player.js';
import { createCampusPhysics } from '../src/world/campus-physics.js';
import { createEventBus } from '../src/core/events.js';
import { createLeanController, LEAN_TUNING } from '../src/player/lean.js';
import { rayPlayerDistance } from '../src/combat/targeting.js';
import { KEY_BINDINGS } from '../src/input/input.js';

function setup(colliders=[]) {
  const context={
    params:{},camera:new PerspectiveCamera(74,1.7,.08,300),
    events:createEventBus(),render:{post:{}},
    input:{lean:0,move:{x:0,y:0},look:{dx:0,dy:0},pressed:()=>false},
  };
  context.physics=createCampusPhysics(context,{
    bounds:{minX:-10,maxX:10,minZ:-10,maxZ:10},groundY:0,colliders,
  });
  context.player=createPlayer(context);
  context.player.reset({pos:new Vector3(),yaw:0});
  const step=(frames=60)=>{for(let i=0;i<frames;i++)context.player.update(1/60);};
  return {context,step};
}

test('Q and E are separate hold-to-lean inputs and interaction is F',()=>{
  assert.equal(KEY_BINDINGS.KeyQ,'leanLeft');
  assert.equal(KEY_BINDINGS.KeyE,'leanRight');
  assert.equal(KEY_BINDINGS.KeyF,'interact');
});

test('the real player leans symmetrically, rolls the view, and returns without moving feet',()=>{
  const {context:c,step}=setup();
  const feet=c.player.pos.clone();
  c.input.lean=-1;step();
  assert.ok(Math.abs(c.camera.position.x+LEAN_TUNING.distance)<.001);
  assert.ok(c.camera.rotation.z>.2);
  assert.deepEqual(c.player.pos.toArray(),feet.toArray());
  assert.deepEqual(c.player.eye.toArray(),c.camera.position.toArray());
  c.input.lean=1;step();
  assert.ok(Math.abs(c.camera.position.x-LEAN_TUNING.distance)<.001);
  assert.ok(c.camera.rotation.z<-.2);
  c.input.lean=0;step();
  assert.ok(Math.abs(c.camera.position.x)<.001);
  assert.ok(Math.abs(c.camera.rotation.z)<.001);
});

test('lean follows facing, supports crouch and ADS, and resets cleanly',()=>{
  const {context:c,step}=setup();
  c.player.reset({pos:new Vector3(),yaw:Math.PI/2});
  c.input.lean=1;c.input.ads=true;c.input.crouch=true;step();
  assert.ok(c.player.crouching);
  assert.ok(Math.abs(c.camera.position.z+LEAN_TUNING.distance)<.001);
  assert.ok(c.camera.position.y<1.05);
  assert.ok(c.player.ads>.99);
  c.player.reset({pos:new Vector3(),yaw:0});
  assert.equal(c.player.lean,0);
  assert.equal(c.camera.position.x,0);
  assert.equal(c.camera.rotation.z,0);
});

test('a wall stops the swept head before the camera can cross it',()=>{
  const {context:c,step}=setup([{minX:.42,maxX:.55,minY:0,maxY:3,minZ:-4,maxZ:4}]);
  c.input.lean=1;step();
  assert.ok(c.camera.position.x>0);
  assert.ok(c.camera.position.x+LEAN_TUNING.headRadius<.42);
  assert.ok(c.player.lean<.6);
  assert.deepEqual(c.player.pos.toArray(),[0,0,0]);
});

test('the ballistic BVH also blocks leaning through a thin visible surface',()=>{
  const physics=createCampusPhysics({}, {groundY:0}, {triangles:[.3,0,-2,.3,3,-2,.3,3,2,.3,0,-2,.3,3,2,.3,0,2]});
  const lean=createLeanController();
  let state;
  for(let i=0;i<60;i++)state=lean.update(1/60,1,new Vector3(0,1.68,0),0,physics);
  assert.ok(state.eye.x+LEAN_TUNING.headRadius<.3);
  assert.ok(state.amount<.4);
});

test('an exposed leaning head is hittable and world cover still truncates the ray',()=>{
  const player={pos:new Vector3(),eye:new Vector3(.48,1.6,0),lean:1,alive:true};
  const origin=new Vector3(.48,1.6,10),direction=new Vector3(0,0,-1);
  assert.ok(rayPlayerDistance(origin,direction,player,20)>9);
  assert.equal(rayPlayerDistance(origin,direction,player,5),null);
  player.lean=0;
  assert.equal(rayPlayerDistance(origin,direction,player,20),null);
});
