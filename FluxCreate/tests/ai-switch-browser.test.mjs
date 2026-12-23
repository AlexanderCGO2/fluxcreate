import test from 'node:test';
import assert from 'node:assert/strict';
import {createAISwitch} from '../shared/ai-switch.mjs';
const shelf=()=>{const kept=new Map();return{getItem:k=>kept.get(k)??null,setItem:(k,v)=>kept.set(k,v)};};
const answer=(on,extra={})=>async()=>Response.json({on,scope:'computer',locked:false,...extra});

test('on-device tools ask the switch and say where to turn AI on',async()=>{
 const storage=shelf();await createAISwitch({app:'fluxoto',storage,fetchImpl:answer(true)}).require();
 await assert.rejects(createAISwitch({app:'fluxoto',storage,fetchImpl:answer(false)}).require(),/turned off.*General settings/i);
});
test('without a connection the last known choice still counts, and a new device starts with AI on',async()=>{
 const down=async()=>{throw TypeError('offline');},storage=shelf();await createAISwitch({app:'fluxoto',storage,fetchImpl:down}).require();
 await createAISwitch({app:'fluxoto',storage,fetchImpl:answer(false)}).read();await assert.rejects(createAISwitch({app:'fluxoto',storage,fetchImpl:down}).require(),/turned off/);
 await createAISwitch({app:'fluxoto',storage,fetchImpl:answer(true)}).read();await createAISwitch({app:'fluxoto',storage,fetchImpl:down}).require();
});
test('a change is sent to the server, and a refusal is passed on without changing the known choice',async()=>{
 const storage=shelf(),sent=[],ok=createAISwitch({app:'fluxoto',storage,fetchImpl:async(url,options)=>{sent.push([url,options.method,JSON.parse(options.body)]);return Response.json({on:false,scope:'browser',locked:false});}});
 assert.equal((await ok.set(false)).scope,'browser');assert.deepEqual(sent,[['/api/settings/ai','POST',{on:false}]]);
 const refused=createAISwitch({app:'fluxoto',storage,fetchImpl:async()=>Response.json({error:'The owner of this server turned AI off for everyone.'},{status:409})});
 await assert.rejects(refused.set(true),/owner of this server/);await assert.rejects(createAISwitch({app:'fluxoto',storage,fetchImpl:async()=>{throw TypeError();}}).require(),/turned off/);
});
