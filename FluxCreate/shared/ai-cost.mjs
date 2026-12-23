// Prices come from the live model catalog. A missing price is not a free request,
// so an unpriced model is counted at a fixed assumed amount that keeps limits meaningful.
export const ASSUMED_USD=Object.freeze({text:0.1,image:0.25,video:5,audio:0.25,music:0.25});
/** Generous token counts for attached media, because providers count pictures and sound differently. */
export const MEDIA_TOKENS=Object.freeze({image:1600,audioSecond:40});
const number=value=>{const n=typeof value==='string'&&value.trim()||typeof value==='number'?Number(value):NaN;return Number.isFinite(n)&&n>=0?n:undefined;};
const defined=object=>Object.fromEntries(Object.entries(object).filter(([,value])=>value!==undefined));
const list=value=>Array.isArray(value)?value.slice(0,100).filter(item=>item&&typeof item==='object'):[];

/** Keep only the prices FluxCreate can apply, from one raw Gateway catalog entry. */
export function costSpec(model){
 const pricing=model?.pricing&&typeof model.pricing==='object'?model.pricing:{};
 // Entries that name an operation (such as web grounding) are add-ons, not a price per image.
 const imageSizes=list(pricing.image_dimension_quality_pricing).filter(item=>!item.operation&&number(item.cost)!==undefined).map(item=>({size:String(item.size??'default').slice(0,40),usd:number(item.cost)}));
 const seconds=list(pricing.video_duration_pricing).map(item=>number(item.cost_per_second)).filter(value=>value!==undefined);
 return defined({input:number(pricing.input),output:number(pricing.output),image:number(pricing.image),imageSizes:imageSizes.length?imageSizes:undefined,videoPerSecond:seconds.length?Math.max(...seconds):undefined,speechPerCharacter:number(pricing.speech_input_character_cost)});
}
function imagePrice(cost,size){
 const sizes=cost.imageSizes||[],most=items=>items.length?Math.max(...items.map(item=>item.usd)):undefined;
 return (size&&size!=='auto'?most(sizes.filter(item=>item.size===size)):undefined)??cost.image??most(sizes.filter(item=>item.size==='default'))??most(sizes);
}
const round=usd=>Math.ceil(usd*1e6-1e-6)/1e6;
/** The most a request is expected to cost at published prices. Providers can still bill differently. */
export function estimateCost(request,model){
 const cost=model?.cost||{},prompt=typeof request.prompt==='string'?request.prompt.length:0;let usd;
 if(request.kind==='text'&&cost.input!==undefined&&cost.output!==undefined)usd=(prompt/3+50+(request.mediaTokens||0))*cost.input+(request.maxOutputTokens||2048)*cost.output;
 if(request.kind==='image')usd=imagePrice(cost,request.size);
 if(request.kind==='video'&&cost.videoPerSecond!==undefined){const seconds=request.duration??(model.video?.durations?.length?Math.max(...model.video.durations):undefined);if(seconds)usd=seconds*cost.videoPerSecond;}
 if(request.kind==='audio'&&cost.speechPerCharacter!==undefined)usd=prompt*cost.speechPerCharacter;
 if(request.kind==='music'&&cost.musicPerSecond!==undefined&&request.durationSeconds)usd=request.durationSeconds*cost.musicPerSecond;
 return usd===undefined?{usd:ASSUMED_USD[request.kind]??ASSUMED_USD.video,basis:'assumed'}:{usd:round(usd),basis:'published'};
}
/** Text can be settled exactly from the token counts the provider returned. */
export function usageCost(usage,model){
 const cost=model?.cost||{};if([cost.input,cost.output,usage?.inputTokens,usage?.outputTokens].some(value=>!Number.isFinite(value)))return undefined;
 return round(usage.inputTokens*cost.input+usage.outputTokens*cost.output);
}
export function formatUsd(usd){return usd===0?'$0':usd<0.01?'less than $0.01':'$'+usd.toFixed(2);}
