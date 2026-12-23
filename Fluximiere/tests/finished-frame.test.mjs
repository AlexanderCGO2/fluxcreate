import test from 'node:test';
import assert from 'node:assert/strict';
import {createProject} from '../src/model.mjs';
import {encodeBinaryProject,decodeBinaryProject} from '../src/binary-project.mjs';
import {finishedFrame} from '../src/finished-frame.mjs';

const header=async file=>{const bytes=await file.slice(20,24).arrayBuffer();return JSON.parse(await file.slice(24,24+new DataView(bytes).getUint32(0)).text());};
const finished={version:1,width:4,height:2,savedAt:'2026-01-01T00:00:00.000Z',exact:true,time:1.5,picture:'data:image/png;base64,AAAA'};
const project=()=>({...createProject(),assets:[{id:'v',type:'video',name:'v',src:'',blob:new Blob([new Uint8Array(9)],{type:'video/webm'})}]});
test('a project with media carries the finished picture and still opens',async()=>{
  let limit=0;const file=await encodeBinaryProject(project(),async n=>{limit=n;return finished;});assert.deepEqual((await header(file)).finished,finished);assert.ok(limit>60*1024*1024&&limit<64*1024*1024);
  const back=await decodeBinaryProject(file);assert.ok(!('finished' in back));assert.equal(back.assets[0].blob.size,9);
});
test('without a usable picture the project is saved as before',async()=>{
  const p=project(),plain=await encodeBinaryProject(p);assert.ok(!('finished' in await header(plain)));
  for(const made of [null,{...finished,picture:'https://example.com/a.png'}])assert.deepEqual(await header(await encodeBinaryProject(p,async()=>made)),await header(plain));
  // There is no canvas here, as in a browser that cannot draw the frame.
  assert.equal(await finishedFrame(createProject(),1),null);
});
