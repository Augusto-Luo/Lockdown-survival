import test from 'node:test';
import assert from 'node:assert/strict';
import { rayPlayerDistance, canMeleePlayer } from '../src/combat/targeting.js';

test('crouching clears a chest-height enemy ray; standing remains hittable',()=>{
  const player={pos:{x:0,y:0,z:0},alive:true,crouching:false};
  const origin={x:0,y:1.5,z:10},dir={x:0,y:0,z:-1};
  assert.ok(rayPlayerDistance(origin,dir,player,20)>9);
  player.crouching=true;
  assert.equal(rayPlayerDistance(origin,dir,player,20),null);
  assert.ok(rayPlayerDistance({...origin,y:.6},dir,player,20)>9);
});

test('enemy ray behind solid cover cannot damage the player',()=>{
  const player={pos:{x:0,y:0,z:0},alive:true};
  assert.equal(rayPlayerDistance({x:0,y:.9,z:10},{x:0,y:0,z:-1},player,5),null);
});

test('melee requires nearby vertical bodies and an unobstructed segment',()=>{
  const player={pos:{x:0,y:8.5,z:0},alive:true};
  const clear={lineOfSight:()=>true},blocked={lineOfSight:()=>false};
  assert.equal(canMeleePlayer({x:.5,y:0,z:0},player,clear),false);
  assert.equal(canMeleePlayer({x:.5,y:8.5,z:0},player,blocked),false);
  assert.equal(canMeleePlayer({x:.5,y:8.3,z:0},player,clear),true);
});
