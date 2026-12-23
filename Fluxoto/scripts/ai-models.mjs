// Shared by the AI browser checks: serves the pinned model files from FLUX_MODELS in place of the download site.
// The files are too large for the repository. Each folder is named after the model's id in FluxFX/ai/models.mjs.
import fs from 'node:fs/promises';import http from 'node:http';import path from 'node:path';
import {MODELS,filesOf} from '../../FluxFX/ai/models.mjs';
const HUB='https://huggingface.co/';
export async function serveModels(folder){
 const known=new Map(Object.entries(MODELS).flatMap(([id,m])=>filesOf(m).filter(f=>f.url.startsWith(HUB)).map(f=>['/'+f.url.slice(HUB.length),path.join(folder,id,f.url.split('/').at(-1))]))),asked=[];
 const server=http.createServer(async(q,r)=>{asked.push(q.url);const file=known.get(q.url);if(!file)return r.writeHead(404).end();r.writeHead(200,{'access-control-allow-origin':'*'}).end(await fs.readFile(file));});
 await new Promise(done=>server.listen(0,'127.0.0.1',done));const origin=`http://127.0.0.1:${server.address().port}/`;
 // The worker is the built one. Only the address it downloads from changes, because the files are too large to pass through the browser driver.
 return{asked,rewrite:text=>text.replaceAll(HUB,origin),close:()=>new Promise(done=>{server.closeAllConnections();server.close(done);})};
}
