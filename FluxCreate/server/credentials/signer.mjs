import {X509Certificate,createPrivateKey,sign as signBytes,constants} from 'node:crypto';
import {digitalSourceType} from './xmp.mjs';

const pem=value=>typeof value==='string'?value.replaceAll('\\n','\n').trim()+'\n':'';
function algorithm(key){
 if(key.asymmetricKeyType==='ec'){const alg={prime256v1:['es256','sha256'],secp384r1:['es384','sha384']}[key.asymmetricKeyDetails.namedCurve];if(alg)return {alg:alg[0],sign:data=>signBytes(alg[1],data,{key,dsaEncoding:'ieee-p1363'})};}
 if(key.asymmetricKeyType==='rsa'&&key.asymmetricKeyDetails.modulusLength>=2048)return {alg:'ps256',sign:data=>signBytes('sha256',data,{key,padding:constants.RSA_PKCS1_PSS_PADDING,saltLength:32})};
 throw Error('Unsupported signing key');
}
/** Read the server-only certificate chain and key. Returns null when neither is set. */
export function readSigningConfig(env=process.env){
 const chain=pem(env.FLUXCREATE_C2PA_CERTIFICATE),keyText=pem(env.FLUXCREATE_C2PA_KEY);if(!chain.trim()&&!keyText.trim())return null;
 const blocks=chain.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g);if(!blocks)throw Error('The signing certificate is missing');
 const key=createPrivateKey(keyText);if(!new X509Certificate(blocks[0]).checkPrivateKey(key))throw Error('The signing certificate does not match its key');
 const tsaUrl=env.FLUXCREATE_C2PA_TIMESTAMP_URL?new URL(env.FLUXCREATE_C2PA_TIMESTAMP_URL).href:'';
 return {...algorithm(key),certs:[Buffer.from(blocks.join('\n')+'\n')],tsaUrl};
}

function manifest(record,title,continued){
 return {claim_generator_info:[{name:'FluxCreate',version:'0.2.0'}],title,assertions:[
  {label:'c2pa.actions.v2',data:{actions:[{action:continued?'c2pa.edited.metadata':'c2pa.created',when:record.createdAt,softwareAgent:{name:record.model},digitalSourceType:digitalSourceType(record)}]}},
  {label:'studio.fluxcreate.ai-record',data:record}]};
}
/** Sign one file. The library checks the finished file before it returns. */
export async function signMedia({bytes,original,mimeType,record,config,library}){
 const {Builder,CallbackSigner,Context}=library,context=new Context({builder:{thumbnail:{enabled:false}},verify:{verifyAfterSign:true}});
 const build=async tsaUrl=>{
  const builder=await Builder.withJsonAsync(manifest(record,`FluxCreate AI result.${mimeType.split('/')[1]}`,!!original),context);
  // Keep the provider's own credentials as the history of this file.
  if(original){builder.setIntent('edit');await builder.addIngredient(JSON.stringify({title:'Provider result',format:mimeType,relationship:'parentOf'}),{buffer:original,mimeType});}
  const signer=CallbackSigner.newSigner({alg:config.alg,certs:config.certs,reserveSize:20000,directCoseHandling:false,...(tsaUrl?{tsaUrl}:{})},async data=>config.sign(data)),output={buffer:null};
  await builder.signAsync(signer,{buffer:bytes,mimeType},output);if(!output.buffer?.length)throw Error('Signing returned no file');return Buffer.from(output.buffer);
 };
 if(config.tsaUrl)try{return {bytes:await build(config.tsaUrl),timestamped:true};}catch{/* A timestamp service outage must not remove the signature. */}
 return {bytes:await build(''),timestamped:false};
}
