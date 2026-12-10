import test from 'node:test';
import assert from 'node:assert/strict';
import { renderTargetSize } from '../src/render/resolution.js';

test('Retina rendering adapts immediately from the capped baseline',()=>{
  const base=renderTargetSize(1920,1080,2,1,1,2300000);
  const reduced=renderTargetSize(1920,1080,2,1,.8,2300000);
  assert.ok(Math.abs(base[0]*base[1]-2300000)<5000);
  assert.ok(Math.abs(reduced[0]/base[0]-.8)<.001);
  assert.ok(Math.abs(reduced[1]/base[1]-.8)<.001);
  assert.ok(reduced[0]*reduced[1]<base[0]*base[1]*.65);
});

test('an uncapped viewport retains quality scale and aspect ratio',()=>{
  assert.deepEqual(renderTargetSize(1280,720,1,.85,1,2300000),[1088,612]);
  const [w,h]=renderTargetSize(1280,720,1,.85,.6,2300000);
  assert.ok(Math.abs(w/h-16/9)<.003);
});
