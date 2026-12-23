import {build} from 'esbuild';
import {mkdir,cp,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const suite=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export async function buildApp(rootURL){
 const root=fileURLToPath(rootURL),dist=path.join(root,'dist');await mkdir(dist,{recursive:true});
 await build({entryPoints:[path.join(root,'src/main.jsx')],bundle:true,outdir:dist,format:'esm',target:'es2022',jsx:'automatic',minify:true,sourcemap:true,logLevel:'info',alias:Object.fromEntries(['react','react-dom','lucide-react'].map(n=>[n,path.join(suite,'node_modules',n)])),define:{'process.env.NODE_ENV':'"production"'},loader:{'.svg':'dataurl'}});
 if(path.basename(root)==='Fluximiere')await build({entryPoints:[path.join(root,'src/music-video/analysis-worker.mjs')],bundle:true,format:'esm',target:'es2022',minify:true,outfile:path.join(dist,'music-analysis-worker.js')});
 // The on-device AI of FluxFoto and FluxVideo: a worker of its own, its runtime and one small correction model. The browser fetches them only when someone asks for an AI tool.
 if(['Fluxoto','Fluximiere'].includes(path.basename(root))){
  const fx=path.resolve(suite,'../FluxFX/ai'),modules=path.join(root,'node_modules');
  await build({entryPoints:[path.join(fx,'worker.mjs')],bundle:true,format:'esm',target:'es2022',minify:true,nodePaths:[modules],outfile:path.join(dist,'ai-worker.js')});
  await cp(path.join(modules,'onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.wasm'),path.join(dist,'ai-runtime.wasm'));
  // Smoke, sparks, water and 3D type, drawn by the FluxEffects engine. Fetched when someone adds or changes one.
  const haidini=path.resolve(suite,'../Haidini'),three=path.join(haidini,'node_modules/three');
  await build({entryPoints:{'scene-renderer':path.join(fx,'../scene-renderer.mjs'),'scene-worker':path.join(haidini,'src/engine/simulation.worker.ts')},bundle:true,outdir:dist,format:'esm',target:'es2022',minify:true,alias:{three,'three/addons':path.join(three,'examples/jsm'),zod:path.join(haidini,'node_modules/zod')},define:{'process.env.NODE_ENV':'"production"'}});
  await cp(path.join(fx,'files/sam2.1-tiny-refine-decoder-fp16.onnx'),path.join(dist,'ai-correct.onnx'));
 }
 await cp(path.join(root,'public'),dist,{recursive:true});
 const title=({Fluxoto:'FluxFoto',Fluxidesign:'FluxDesign',Fluximiere:'FluxVideo'})[path.basename(root)]||path.basename(root);await writeFile(path.join(dist,'index.html'),`<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="#f6f6f7"><title>${title}</title><link rel="stylesheet" href="./main.css"></head><body><div id="root"></div><script type="module" src="./main.js"></script></body></html>`);
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))await buildApp(new URL('../',import.meta.url));
