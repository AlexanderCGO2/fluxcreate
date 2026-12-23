// Models that Vercel documents as accepting a source image: image models at /v1/images/edits, language models
// that draw (Gemini) in a chat message, because the edits address refuses them. A model name alone is
// insufficient: the live catalog must still offer the model with image output. The catalog's own list of
// inputs is not used, because it names only text for models the documentation lists here.
// mask: the documented example sends an area mask to this model. Whether a model obeys one is not
// guaranteed, so callers must keep the area themselves. See FluxFoto's src/repair.mjs.
const EDIT_MODELS=new Map([['openai/gpt-image-2',{mask:true}],['bfl/flux-kontext-pro',{mask:false}],['google/gemini-3.1-flash-image',{mask:false}],['spacexai/grok-imagine-image',{mask:false}]]);
export function imageEditCapability(raw){
 const known=EDIT_MODELS.get(raw.id);if(!known||!(raw.type==='image'||raw.modalities?.output?.includes('image')))return undefined;
 return {supported:true,operation:'reference-image-edit',mask:known.mask,upscale:false,referenceCount:1,maxBase64:3500000,maxDimension:8192,maxPixels:32000000,limits:'One PNG, JPEG or WebP source, up to 3.5 MB base64 and 32 megapixels. Output dimensions are chosen by the model.',priceBasis:'Gateway bills provider usage; catalog rates are indicative, not a quote. Cancellation may not stop provider charges.',documentation:'https://vercel.com/docs/ai-gateway/modalities/image-generation/openai#editing-images'};
}
