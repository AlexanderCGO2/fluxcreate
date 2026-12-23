import test from 'node:test';
import assert from 'node:assert/strict';
import {costSpec,estimateCost,ASSUMED_USD} from '../shared/ai-cost.mjs';
const model=(type,pricing,extra={})=>({cost:costSpec({type,pricing}),...extra});
test('text is estimated at its full output limit from published token prices',()=>{
 const estimate=estimateCost({kind:'text',prompt:'x'.repeat(300),maxOutputTokens:1000},model('language',{input:'0.000001',output:'0.00001'}));
 assert.equal(estimate.basis,'published');assert.ok(estimate.usd>=0.0101&&estimate.usd<0.0105);
});
test('an image uses the price of the chosen size, and web grounding is not an image price',()=>{
 const priced=model('image',{image:'0.048',image_dimension_quality_pricing:[{size:'1536x1024',quality:'low',cost:'0.02'},{size:'1536x1024',quality:'high',cost:'0.07'},{operation:'web-grounding',cost:'9'}]});
 assert.equal(estimateCost({kind:'image',size:'1536x1024',prompt:'a'},priced).usd,0.07);
 assert.equal(estimateCost({kind:'image',size:'auto',prompt:'a'},priced).usd,0.048);
});
test('a video without a chosen length is estimated at the longest length and dearest rate',()=>{
 const priced=model('video',{video_duration_pricing:[{resolution:'480p',cost_per_second:'0.05'},{resolution:'1080p',cost_per_second:'0.2'}]},{video:{durations:[4,8]}});
 assert.equal(estimateCost({kind:'video',prompt:'a'},priced).usd,1.6);
 assert.equal(estimateCost({kind:'video',prompt:'a',duration:4},priced).usd,0.8);
});
test('speech priced per character and music priced per second are published estimates',()=>{
 assert.equal(estimateCost({kind:'audio',prompt:'x'.repeat(100)},model('speech',{speech_input_character_cost:'0.00001'})).usd,0.001);
 assert.deepEqual(estimateCost({kind:'music',durationSeconds:60},{cost:{musicPerSecond:0.0025}}),{usd:0.15,basis:'published'});
});
test('a model without a usable price is counted at an assumed amount and labelled so',()=>{
 for(const kind of ['text','image','video','audio','music'])assert.deepEqual(estimateCost({kind,prompt:'a'},model('image',{input:'nonsense'})),{usd:ASSUMED_USD[kind],basis:'assumed'});
 assert.equal(estimateCost({kind:'image',prompt:'a'},undefined).basis,'assumed');
 assert.equal(estimateCost({kind:'image',prompt:'a'},model('image',{input:'0.000005',output:'0.00003'})).basis,'assumed','token prices alone do not bound an image');
});
