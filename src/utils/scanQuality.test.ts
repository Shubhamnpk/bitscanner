import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeScanLighting } from './scanQuality';

test('dark paper is normalized without turning dark ink into paper', () => {
  const w=128,h=128,d=new Uint8ClampedArray(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const gray=x<64?80:190;const i=(y*w+x)*4;
    const ink=(x%16<2 && y%16<7);
    d[i]=d[i+1]=d[i+2]=ink?Math.round(gray*.15):gray;d[i+3]=255;
  }
  normalizeScanLighting(d,w,h,100);
  assert.ok(d[(20*w+20)*4]>220);
  assert.ok(d[(20*w+100)*4]>220);
  assert.ok(d[(16*w+16)*4]<65);
  assert.ok(d[(16*w+96)*4]<65);
});

test('strength zero preserves pixels exactly', () => {
  const d=new Uint8ClampedArray(64*64*4).fill(85);const before=d.slice();
  normalizeScanLighting(d,64,64,0);assert.deepEqual(d,before);
});

test('strong red ink remains red and alpha is preserved', () => {
 const w=64,h=64,d=new Uint8ClampedArray(w*h*4);
 for(let i=0;i<d.length;i+=4){d[i]=d[i+1]=d[i+2]=100;d[i+3]=255}
 const p=(22*w+22)*4;d.set([60,15,12,255],p);d.set([10,20,30,0],p+4);
 normalizeScanLighting(d,w,h,100);
 assert.ok(d[p]>d[p+1]*3 && d[p]>d[p+2]*3);assert.deepEqual(Array.from(d.slice(p+4,p+8)),[10,20,30,0]);
});
