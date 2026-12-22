import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync,globSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {validateAIRecord,validateCredentials,describeCredentials} from '../shared/ai-record.mjs';
import {addLabel,hasCredentials,hasXMP} from '../server/credentials/xmp.mjs';
import {createCredentialService} from '../server/credentials/index.mjs';
import {sendVideoContent} from '../../FluxLab/server/video-media.mjs';

// Tiny synthetic files: flat colour pictures, one flat clip and a short sine tone.
const media=Object.fromEntries(Object.entries(JSON.parse(readFileSync(new URL('./fixtures/credential-media.json',import.meta.url),'utf8'))).map(([type,data])=>[type,Buffer.from(data,'base64')]));
const markable=['image/png','image/jpeg','image/webp','video/mp4','audio/mpeg','audio/wav'];
const record={version:1,model:'maker/model-1',provider:'maker',gateway:'Vercel AI Gateway',operation:'generate',createdAt:'2026-12-22T20:00:00.000Z',requestId:'11111111-1111-4111-8111-111111111111',approval:{kind:'person',at:'2026-12-22T19:59:00.000Z',scope:'one-request'}};
const plain=createCredentialService({env:{}}),image=(type='image/png')=>({id:'r',kind:'image',prompt:'secret prompt words',aiRecord:record,images:[{mimeType:type,src:`data:${type};base64,${media[type].toString('base64')}`}]});

test('the record keeps known fields only and never invents an approval',()=>{
 assert.deepEqual(validateAIRecord({...record,prompt:'private',email:'private'}),record);
 const {approval,...rest}=record;assert.equal('approval' in validateAIRecord(rest),false);
 assert.equal('approval' in validateAIRecord({...record,approval:{...approval,kind:'mcp-client'}}),false);
 for(const bad of [null,{...record,model:''},{...record,createdAt:'yesterday'},{...record,model:'a\u0000b'},{...record,version:2}])assert.equal(validateAIRecord(bad),null);
});
test('each supported file gets a readable label and WebM is reported as unmarked',async()=>{
 for(const type of markable){
  const done=await plain.markVideo({body:media[type],mimeType:type},record);
  assert.deepEqual(done.credentials,{version:1,status:'labelled',reason:'not-configured'},type);
  const xml=done.body.toString('utf8');assert.match(xml,/digitalsourcetype\/trainedAlgorithmicMedia/);assert.match(xml,/maker\/model-1/);assert.match(xml,/approved by a person at 2026-12-22T19:59/);
 }
 const webm=await plain.markVideo({body:media['video/webm'],mimeType:'video/webm'},record);
 assert.deepEqual(webm.credentials,{version:1,status:'unmarked',reason:'format'});assert.deepEqual(webm.body,media['video/webm']);
});
test('labels escape model names, state a missing approval and never replace existing metadata',()=>{
 const {approval,...rest}=record,xml=addLabel(media['image/png'],'image/png',{...rest,model:'a"<b>&c',operation:'edit'}).toString('utf8');
 assert.match(xml,/a&quot;&lt;b&gt;&amp;c/);assert.match(xml,/Approval not recorded/);assert.match(xml,/compositeWithTrainedAlgorithmicMedia/);
 const once=addLabel(media['image/jpeg'],'image/jpeg',record);assert.equal(hasXMP(once),true);assert.throws(()=>addLabel(once,'image/jpeg',record),e=>e.reason==='existing-metadata');
});
test('damaged files and missing records keep their exact bytes',async()=>{
 for(const type of markable){const broken=media[type].subarray(0,7),done=await plain.markVideo({body:broken,mimeType:type},record);assert.equal(done.credentials.status,'unmarked',type);assert.deepEqual(done.body,broken);}
 const none=await plain.markResult({...image(),aiRecord:undefined});assert.deepEqual(none.credentials,{version:1,status:'unmarked',reason:'no-record'});assert.deepEqual(none.images,image().images);
 const text=await plain.markResult({kind:'text',text:'Hello',images:[],aiRecord:record});assert.equal(text.credentials.reason,'text');
});
test('a file that already holds credentials is not changed when it cannot be signed',async()=>{
 const body=Buffer.concat([media['image/png'],Buffer.from('jumbjumdc2pa')]),done=await plain.markVideo({body,mimeType:'image/png'},record);
 assert.equal(hasCredentials(body),true);assert.equal(done.credentials.status,'provider');assert.deepEqual(done.body,body);
});
test('a bad key or a missing library still labels the file and never prints the key',async()=>{
 const lines=[],env={FLUXCREATE_C2PA_CERTIFICATE:'not a certificate',FLUXCREATE_C2PA_KEY:'do-not-print'};
 const done=await createCredentialService({env,warn:line=>lines.push(line)}).markResult(image());
 assert.deepEqual(done.credentials,{version:1,status:'labelled',reason:'signing-failed'});assert.equal(lines.length,1);assert.doesNotMatch(lines[0],/do-not-print/);
});
test('the video route marks a stream, reports the outcome in a header and still streams without a record',async()=>{
 const response=()=>{const parts=[];return {parts,writeHead(status,headers){this.status=status;this.headers=headers;},write(part){parts.push(Buffer.from(part));return true;},end(){this.done=true;},once(){},removeListener(){},destroy(){}};};
 const content=()=>({mimeType:'video/mp4',body:new Blob([media['video/mp4']]).stream()});
 const marked=response();await sendVideoContent(marked,{...content(),aiRecord:record},{mark:plain.markVideo});
 assert.equal(JSON.parse(marked.headers['X-Flux-Credentials']).status,'labelled');assert.match(Buffer.concat(marked.parts).toString(),/trainedAlgorithmicMedia/);
 const bare=response();await sendVideoContent(bare,content());assert.equal('X-Flux-Credentials' in bare.headers,false);assert.deepEqual(Buffer.concat(bare.parts),media['video/mp4']);
});
test('the words shown to a person match the outcome',()=>{
 assert.match(describeCredentials({version:1,status:'signed'}),/signed Content Credentials/);assert.match(describeCredentials({version:1,status:'labelled'}),/not signed/);
 assert.match(describeCredentials(undefined),/No AI label was recorded/);assert.equal(validateCredentials({version:1,status:'certified'}),null);
});

const native=process.platform==='linux'&&process.arch==='x64';
test('hosting ships the signing library that the bundler cannot find by itself',{skip:!native},()=>{
 const root=path.resolve(import.meta.dirname,'../..'),{includeFiles}=JSON.parse(readFileSync(path.join(root,'vercel.json'),'utf8')).functions['api/dispatch.mjs'];
 const files=globSync(includeFiles,{cwd:root});assert.equal(files.length,1);assert.equal(existsSync(path.join(root,files[0])),true);
});
test('signed files verify, keep the record and detect a later change',{skip:!native},async t=>{
 // A throwaway certificate authority, created for this run only.
 const dir=mkdtempSync(path.join(os.tmpdir(),'flux-c2pa-')),run=(...args)=>execFileSync('openssl',args,{cwd:dir,stdio:'ignore'}),read=name=>readFileSync(path.join(dir,name),'utf8');t.after(()=>rmSync(dir,{recursive:true,force:true}));
 run('req','-x509','-newkey','ec','-pkeyopt','ec_paramgen_curve:prime256v1','-nodes','-keyout','ca.key','-out','ca.pem','-days','2','-subj','/CN=Test root/O=Test');
 run('req','-newkey','ec','-pkeyopt','ec_paramgen_curve:prime256v1','-nodes','-keyout','leaf.key','-out','leaf.csr','-subj','/CN=Test signer/O=Test');
 writeFileSync(path.join(dir,'ext'),'basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=emailProtection\nsubjectKeyIdentifier=hash\nauthorityKeyIdentifier=keyid\n');
 run('x509','-req','-in','leaf.csr','-CA','ca.pem','-CAkey','ca.key','-CAcreateserial','-days','2','-extfile','ext','-out','leaf.pem');
 // Hosting dashboards often store line breaks as \n.
 const env={FLUXCREATE_C2PA_CERTIFICATE:(read('leaf.pem')+read('ca.pem')).replaceAll('\n','\\n'),FLUXCREATE_C2PA_KEY:read('leaf.key')},service=createCredentialService({env}),{Reader}=await import('@contentauth/c2pa-node');
 const inspect=async(buffer,mimeType)=>{const store=(await Reader.fromAsset({buffer,mimeType})).json();return {state:store.validation_state,count:Object.keys(store.manifests).length,active:store.manifests[store.active_manifest]};};
 for(const type of markable){
  const done=await service.markVideo({body:media[type],mimeType:type},record);assert.deepEqual(done.credentials,{version:1,status:'signed'},type);
  const {state,active}=await inspect(done.body,type);assert.equal(state,'Valid',type);
  assert.deepEqual(active.assertions.find(a=>a.label==='studio.fluxcreate.ai-record').data,record);
  const action=active.assertions.find(a=>a.label==='c2pa.actions.v2').data.actions[0];assert.equal(action.action,'c2pa.created');assert.match(action.digitalSourceType,/trainedAlgorithmicMedia$/);assert.equal(action.softwareAgent.name,record.model);
  assert.match(done.body.toString('utf8'),/Iptc4xmpExt:DigitalSourceType/);
 }
 const first=Buffer.from((await service.markResult(image())).images[0].src.split(',')[1],'base64');assert.equal(first.includes('secret prompt words'),false);
 const second=await service.markVideo({body:first,mimeType:'image/png'},record),chain=await inspect(second.body,'image/png');assert.equal(chain.state,'Valid');assert.equal(chain.count,2);assert.equal(chain.active.ingredients[0].relationship,'parentOf');
 const changed=Buffer.from(first);changed[changed.indexOf('IDAT')+6]^=1;assert.equal((await inspect(changed,'image/png')).state,'Invalid');
});
test('marking never makes a result too large to send with its job details',async()=>{
 const bytes=Buffer.concat([media['image/jpeg'],Buffer.alloc(1000000)]),src=`data:image/jpeg;base64,${bytes.toString('base64')}`,result=count=>({...image(),images:Array.from({length:count},()=>({mimeType:'image/jpeg',src}))});
 assert.equal((await plain.markResult(result(2))).credentials.status,'labelled');
 const large=result(3);large.text='x'.repeat(4*1024*1024-1000-Buffer.byteLength(JSON.stringify(large)));
 const done=await plain.markResult(large);assert.deepEqual(done.credentials,{version:1,status:'unmarked',reason:'too-large'});assert.deepEqual(done.images,large.images);
 large.text=large.text.slice(100000);assert.equal((await plain.markResult(large)).credentials.reason,'too-large','the room for job details is kept');
 large.text=large.text.slice(100000);assert.equal((await plain.markResult(large)).credentials.status,'labelled');
});
