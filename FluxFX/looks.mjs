// Starting points, not finished answers. Each one is an ordinary stack that stays fully editable.
export const STARTER_LOOKS=Object.freeze([
  {name:'Golden hour',effects:[{effect:'white-balance',settings:{warmth:28,tint:4}},{effect:'curves',settings:{curves:{rgb:[[0,.02],[.25,.22],[.75,.8],[1,1]]}}},{effect:'glow',settings:{amount:28,size:55,threshold:55}},{effect:'vignette',settings:{amount:18,size:55,softness:80}}]},
  {name:'Night film',effects:[{effect:'color-wheels',settings:{shadowsHue:200,shadowsAmount:22,highlightsHue:35,highlightsAmount:16}},{effect:'halation',settings:{amount:48,size:30,threshold:62,hue:12}},{effect:'grain',settings:{amount:34,size:38,color:20,seed:7}},{effect:'vignette',settings:{amount:30,size:48,softness:75}}]},
  {name:'Clean product',effects:[{effect:'exposure',settings:{stops:.25}},{effect:'curves',settings:{curves:{rgb:[[0,0],[.25,.2],[.75,.82],[1,1]]}}},{effect:'sharpen',settings:{amount:70,radius:.9}}]},
  {name:'Soft portrait',effects:[{effect:'white-balance',settings:{warmth:10,tint:4}},{effect:'curves',settings:{curves:{rgb:[[0,.04],[.3,.32],[.75,.79],[1,.98]]}}},{effect:'glow',settings:{amount:16,size:70,threshold:35}}]},
  {name:'Morning mist',effects:[{effect:'haze',settings:{amount:42,warmth:-12}},{effect:'white-balance',settings:{warmth:-10}},{effect:'curves',settings:{curves:{rgb:[[0,.03],[.5,.5],[1,.97]]}}}]},
]);
