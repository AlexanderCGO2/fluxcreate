// The models each tool may use. To swap one, change its entry here. If its inputs differ, add a reader for it in worker.mjs.
// Addresses are pinned to one revision, and every file is checked against its SHA-256 before use.
const HUB='https://huggingface.co/',SAM=HUB+'onnx-community/sam2.1-hiera-tiny-ONNX/resolve/b9034919d2d898944252ac8984061e0efa48ed21/onnx/',DEPTH=HUB+'onnx-community/depth-anything-v2-small-ONNX/resolve/c3b67641fd837b2368757101311e5d21e511441e/onnx/';
const file=(url,bytes,sha256)=>Object.freeze({url,bytes,sha256});
const part=(graph,data)=>Object.freeze({graph,data:data??null});

export const RUNTIME=Object.freeze({name:'ONNX Runtime Web 1.31.1',licence:'MIT',file:file('ai-runtime.wasm',28747738,'ca319e9539cd0f1e291cf56074760121eaf39650f5dbf84b6e52c07f4b2944ec')});
export const MODELS=Object.freeze({
  'sam2.1-tiny':Object.freeze({name:'SAM 2.1 Tiny',by:'Meta',licence:'Apache 2.0',page:HUB+'facebook/sam2.1-hiera-tiny',reader:'sam2',size:1024,parts:{
    encoder:part(file(SAM+'vision_encoder_fp16.onnx',314925,'7773e79d589dada8e1e630cc7eb18b17b2c5b4faeb1eaab5ebf9df618ecbd50a'),file(SAM+'vision_encoder_fp16.onnx_data',67005504,'a4dd3759e9b6a476d991fb3493787992e78777e51462695e1bede71ae258103e')),
    decoder:part(file(SAM+'prompt_encoder_mask_decoder_fp16.onnx',229799,'00ac7200451f246e8307aa1a1648113f47dc45625738406403a0e6b86c69fc55'),file(SAM+'prompt_encoder_mask_decoder_fp16.onnx_data',10454016,'027b457a53f5bd76bb401c59555448451d04b4eab6d2f6a6758406b40133ee2c')),
    corrector:part(file('ai-correct.onnx',8967613,'773a7e730e6542121bd2b99d9a86ba3fc9b83a92e1dcc1e032ace96a7d2f4e0f'))}}),
  'birefnet-lite-1024':Object.freeze({name:'BiRefNet Lite',by:'BiRefNet authors, converted by wonfy',licence:'MIT',page:HUB+'wonfy/BiRefNet_lite-ONNX-webgpu',reader:'matte',size:1024,parts:{matte:part(file(HUB+'wonfy/BiRefNet_lite-ONNX-webgpu/resolve/c40eaa22fb1af9edcf75c7b79d25ed8a8e901140/onnx/model_fp16.onnx',123210389,'2290313b335cfdb867eefac47b46aa2b225793fc3deb4da8dbc86e71e9cff2d7'))}}),
  'birefnet-lite-512':Object.freeze({name:'BiRefNet Lite 512',by:'BiRefNet authors, converted by studioludens',licence:'MIT',page:HUB+'studioludens/birefnet-lite-512',reader:'matte',size:512,parts:{matte:part(file(HUB+'studioludens/birefnet-lite-512/resolve/962e67969ec6acec9c19fab76acee4f5e22e990c/onnx/model_fp16.onnx',98484532,'eff9216bb2f9d3f023d9c2b7196845a7485739ab1f231593633e4d2344ffc516'))}}),
  'depth-anything-v2-small':Object.freeze({name:'Depth Anything V2 Small',by:'Depth Anything authors',licence:'Apache 2.0',page:HUB+'depth-anything/Depth-Anything-V2-Small',reader:'depth',size:518,parts:{depth:part(file(DEPTH+'model_fp16.onnx',180471,'3f220770bf259ef0cc1a8253f4f29419d4d15092902d78ded851669291d876e2'),file(DEPTH+'model_fp16.onnx_data',50392064,'4c3b600a87aa247593ceaafb11cd1f40568dc391cd1305d6ad01075079297ddd'))}}),
});
// Which model does which job. The larger cut-out model needs a graphics card.
export const JOBS=Object.freeze({select:{gpu:'sam2.1-tiny',cpu:'sam2.1-tiny'},cutout:{gpu:'birefnet-lite-1024',cpu:'birefnet-lite-512'},depth:{gpu:'depth-anything-v2-small',cpu:'depth-anything-v2-small'}});
export const modelFor=(job,device)=>{const id=JOBS[job]?.[device];if(!id)throw Error('Unknown AI job.');return{id,...MODELS[id]};};
export const filesOf=model=>Object.values(model.parts).flatMap(p=>[p.graph,p.data]).filter(Boolean);
export const megabytes=bytes=>Math.max(1,Math.round(bytes/1e6));
