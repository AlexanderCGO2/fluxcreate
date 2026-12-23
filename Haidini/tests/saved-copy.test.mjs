import test from 'node:test';
import assert from 'node:assert/strict';
import {createProject} from '../src/engine/project.ts';
import {MAX_PACKAGE_BYTES,packWithPicture} from '../src/engine/savedCopy.ts';
import {limitPackage} from '../src/hosted/exchange.mjs';

const pack=(fonts=[])=>({format:'fluxini-project-v1',project:createProject(crypto.randomUUID(),'motion'),fonts});
const picture=letters=>({version:1,width:1920,height:1080,savedAt:'2026-12-23T00:00:00.000Z',exact:true,time:1.5,picture:'data:image/png;base64,'+'A'.repeat(letters)});
const bytes=value=>new TextEncoder().encode(JSON.stringify(value)).length;

test('a saved copy carries the finished picture beside the project, never inside it',async()=>{
 const file=await packWithPicture(pack(),async()=>picture(400));
 assert.equal(file.finished.time,1.5);assert.ok(!('finished' in file.project));
 assert.deepEqual({...file,finished:undefined},{...file,finished:undefined,format:'fluxini-project-v1'});
});
test('the picture may only take the room that is left in a file that still opens',async()=>{
 const big=pack([{id:'f',data:'é'.repeat(3*1024*1024)}]);let room;
 const file=await packWithPicture(big,async limit=>{room=limit;return picture(limit-64);});
 assert.ok(room>9*1024*1024&&room<MAX_PACKAGE_BYTES-bytes(big),String(room));
 assert.ok(file.finished);limitPackage({project:file});
});
test('without room, without a picture or with a damaged one the project is saved as it is',async()=>{
 const full=pack([{id:'f',data:'x'.repeat(MAX_PACKAGE_BYTES-2000)}]);let asked=false;
 assert.equal(await packWithPicture(full,async()=>{asked=true;return picture(4);}),full);assert.equal(asked,false);
 const small=pack();
 for(const make of [async()=>null,async()=>({...picture(4),picture:'https://example.com/a.png'}),async()=>{throw Error('no graphics');}])assert.deepEqual(await packWithPicture(small,make),small);
});
