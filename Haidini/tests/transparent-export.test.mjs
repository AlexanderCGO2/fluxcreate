import test from 'node:test';
import assert from 'node:assert/strict';
import {splitAlpha,ZipWriter,crc32} from '../src/engine/transparentExport.ts';
import {muxWebM} from '../src/engine/renderExport.ts';

test('premultiplied pixels split into straight colour and an alpha plane, top row first',()=>{
  // Two rows as WebGL returns them: bottom row first.
  const {color,alpha}=splitAlpha(new Uint8Array([10,20,30,255, 0,0,0,0,  64,32,0,128, 200,100,50,200]),2,2);
  assert.deepEqual([...color],[128,64,0,255, 255,128,64,255, 10,20,30,255, 0,0,0,255]);
  assert.deepEqual([...alpha.subarray(0,4)],[128,200,255,0]);
  assert.deepEqual([...alpha.subarray(4)],[128,128]);
});
test('odd sizes reserve a whole chroma sample for the last row and column',()=>{
  assert.equal(splitAlpha(new Uint8Array(3*3*4),3,3).alpha.length,9+4+4);
});
test('CRC-32 matches the published check value',()=>assert.equal(crc32(new TextEncoder().encode('123456789')),0xcbf43926));
test('numbered frames are stored in a ZIP whose directory points at each file',async()=>{
  const zip=new ZipWriter();await zip.add('frame-00000.png',new Blob(['first']));await zip.add('frame-00001.png',new Blob(['second!']));
  const data=new Uint8Array(await zip.finish().arrayBuffer()),view=new DataView(data.buffer),end=data.length-22;
  assert.equal(view.getUint32(end,true),0x06054b50);assert.equal(view.getUint16(end+10,true),2);
  let at=view.getUint32(end+16,true);const files={};
  for(let i=0;i<2;i++){assert.equal(view.getUint32(at,true),0x02014b50);const size=view.getUint32(at+24,true),n=view.getUint16(at+28,true),local=view.getUint32(at+42,true),name=new TextDecoder().decode(data.subarray(at+46,at+46+n));
    assert.equal(view.getUint32(local,true),0x04034b50);const start=local+30+view.getUint16(local+26,true);files[name]=new TextDecoder().decode(data.subarray(start,start+size));at+=46+n;}
  assert.deepEqual(files,{'frame-00000.png':'first','frame-00001.png':'second!'});
});
test('a ZIP over its size limit stops with an explanation',async()=>{
  const zip=new ZipWriter(10);await assert.rejects(zip.add('a.png',new Blob(['more than ten bytes'])),/shorter range/);
});
const indexOf=(data,...bytes)=>Buffer.from(data).indexOf(Buffer.from(bytes));
const frame=(i,alpha)=>({timestamp:i*40000,duration:40000,key:i===0,data:new Uint8Array([1,2,3]),...(alpha?{alpha:new Uint8Array([7,8,9,i])}:{})});
test('transparent WebM declares alpha and carries an alpha block with every frame',async()=>{
  const data=new Uint8Array(await muxWebM([frame(0,true),frame(1,true)],64,64,25,'V_VP9').arrayBuffer());
  assert.ok(indexOf(data,0x53,0xc0,0x81,1)>0,'AlphaMode');
  for(const i of [0,1])assert.ok(indexOf(data,0xee,0x81,1,0xa5,0x84,7,8,9,i)>0,'BlockAdditional '+i);
});
test('ordinary WebM output has no alpha fields',async()=>{
  const data=new Uint8Array(await muxWebM([frame(0),frame(1)],64,64,25,'V_VP9').arrayBuffer());
  assert.equal(indexOf(data,0x53,0xc0),-1);assert.equal(indexOf(data,0x75,0xa1),-1);assert.ok(indexOf(data,0xa3)>0);
});
test('a file with only some alpha frames is refused',()=>assert.throws(()=>muxWebM([frame(0,true),frame(1)],64,64,25,'V_VP9'),/alpha/i));
