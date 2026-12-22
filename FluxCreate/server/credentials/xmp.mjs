import {crc32} from 'node:zlib';

const SOURCE='http://cv.iptc.org/newscodes/digitalsourcetype/';
/** IPTC terms: made by a model, or an existing picture changed by a model. */
export const digitalSourceType=record=>SOURCE+(record.operation==='edit'?'compositeWithTrainedAlgorithmicMedia':'trainedAlgorithmicMedia');
export class LabelError extends Error{constructor(reason){super(reason);this.reason=reason;}}
const fail=reason=>{throw new LabelError(reason);};
const escape=value=>value.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));

/** The AI label as an XMP packet, with the IPTC properties that other software reads. */
export function xmpPacket(record){
 const note=[`Made with AI. Model: ${record.model}.`,`Date: ${record.createdAt}.`,record.approval?`One request approved by a person at ${record.approval.at}.`:'Approval not recorded.'].join(' ');
 return Buffer.from(`<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmp:CreatorTool="FluxCreate" xmp:CreateDate="${record.createdAt}" photoshop:Instructions="${escape(note)}" Iptc4xmpExt:AISystemUsed="${escape(record.model)}"><Iptc4xmpExt:DigitalSourceType>${digitalSourceType(record)}</Iptc4xmpExt:DigitalSourceType></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="r"?>`,'utf8');
}

const PNG=Buffer.from([137,80,78,71,13,10,26,10]),UUID_XMP=Buffer.from('be7acfcb97a942e89c71999491e3afac','hex');
const u32=(n,le=false)=>{const b=Buffer.alloc(4);le?b.writeUInt32LE(n):b.writeUInt32BE(n);return b;};
function png(bytes,xmp){
 if(!bytes.subarray(0,8).equals(PNG)||bytes.toString('ascii',12,16)!=='IHDR')fail('format');
 const body=Buffer.concat([Buffer.from('iTXtXML:com.adobe.xmp\0\0\0\0\0','latin1'),xmp]);
 return Buffer.concat([bytes.subarray(0,33),u32(body.length-4),body,u32(crc32(body)),bytes.subarray(33)]);
}
function jpeg(bytes,xmp){
 if(bytes[0]!==255||bytes[1]!==0xd8)fail('format');
 const body=Buffer.concat([Buffer.from('http://ns.adobe.com/xap/1.0/\0','latin1'),xmp]);if(body.length>65533)fail('too-large');
 // JFIF and Exif must stay in front of the XMP segment.
 let at=2;while(at+4<=bytes.length&&bytes[at]===255&&(bytes[at+1]===0xe0||bytes[at+1]===0xe1))at+=2+bytes.readUInt16BE(at+2);if(at>bytes.length)fail('format');
 return Buffer.concat([bytes.subarray(0,at),Buffer.from([255,0xe1,(body.length+2)>>8,(body.length+2)&255]),body,bytes.subarray(at)]);
}
const chunk=(kind,data)=>Buffer.concat([Buffer.from(kind,'latin1'),u32(data.length,true),data,...(data.length%2?[Buffer.alloc(1)]:[])]);
const riff=(kind,parts)=>{const body=Buffer.concat([Buffer.from(kind,'latin1'),...parts]);return Buffer.concat([Buffer.from('RIFF'),u32(body.length,true),body]);};
function riffChunks(bytes,kind){
 if(bytes.toString('latin1',0,4)!=='RIFF'||bytes.toString('latin1',8,12)!==kind||bytes.readUInt32LE(4)+8!==bytes.length)fail('format');
 const chunks=[];let at=12;while(at+8<=bytes.length){const size=bytes.readUInt32LE(at+4),end=at+8+size;if(end>bytes.length)fail('format');chunks.push({kind:bytes.toString('latin1',at,at+4),data:bytes.subarray(at+8,end)});at=end+size%2;}
 return chunks;
}
function webp(bytes,xmp){
 const chunks=riffChunks(bytes,'WEBP'),at=chunks.findIndex(c=>c.kind==='VP8X');
 if(at>=0){const header=Buffer.from(chunks[at].data);if(header.length!==10)fail('format');header[0]|=4;chunks[at]={kind:'VP8X',data:header};}
 else{
  const {kind,data}=chunks[0]||{};let width,height,alpha=false;
  if(kind==='VP8 '&&data.length>=10){width=data.readUInt16LE(6)&0x3fff;height=data.readUInt16LE(8)&0x3fff;}
  else if(kind==='VP8L'&&data.length>=5){const bits=data.readUInt32LE(1);width=(bits&0x3fff)+1;height=((bits>>>14)&0x3fff)+1;alpha=!!(bits>>>28&1);}
  if(!width||!height)fail('format');
  const header=Buffer.alloc(10);header[0]=4|(alpha?16:0);header.writeUIntLE(width-1,4,3);header.writeUIntLE(height-1,7,3);chunks.unshift({kind:'VP8X',data:header});
 }
 return riff('WEBP',[...chunks,{kind:'XMP ',data:xmp}].map(c=>chunk(c.kind,c.data)));
}
const wav=(bytes,xmp)=>riff('WAVE',[...riffChunks(bytes,'WAVE'),{kind:'_PMX',data:xmp}].map(c=>chunk(c.kind,c.data)));
function mp3(bytes,xmp){
 // ID3 sizes use seven bits per byte. Version 2.3 frame sizes use all eight.
 // Zero bytes after the last frame mark the end of the list.
 const synchsafe=n=>Buffer.from([n>>>21&127,n>>>14&127,n>>>7&127,n&127]),owner=Buffer.from('XMP\0','latin1');
 let version=3,frames=Buffer.alloc(0),rest=bytes;
 if(bytes.toString('latin1',0,3)==='ID3'){
  const size=bytes[6]<<21|bytes[7]<<14|bytes[8]<<7|bytes[9];version=bytes[3];
  // Unsynchronisation, extended headers and footers are rare. Leave such files alone.
  if(![3,4].includes(version)||bytes[5]||10+size>bytes.length)fail('existing-metadata');
  frames=bytes.subarray(10,10+size);let used=0;while(used+10<=frames.length&&frames[used]){const f=frames.subarray(used+4,used+8);used+=10+(version===4?f[0]<<21|f[1]<<14|f[2]<<7|f[3]:f.readUInt32BE(0));}
  if(used>frames.length)fail('format');rest=bytes.subarray(10+size);frames=frames.subarray(0,used);
 }
 const data=Buffer.concat([owner,xmp]),frame=Buffer.concat([Buffer.from('PRIV'),version===4?synchsafe(data.length):u32(data.length),Buffer.alloc(2),data]),body=Buffer.concat([frames,frame,Buffer.alloc(16)]);
 return Buffer.concat([Buffer.from([73,68,51,version,0,0]),synchsafe(body.length),body,rest]);
}
function mp4(bytes,xmp){
 let at=0,moov=false;while(at+8<=bytes.length){let size=bytes.readUInt32BE(at);const kind=bytes.toString('latin1',at+4,at+8);if(kind==='moov')moov=true;
  if(size===1){if(at+16>bytes.length)fail('format');size=Number(bytes.readBigUInt64BE(at+8));}
  // A last box of "size 0" runs to the end of the file, so nothing can follow it.
  if(size<8||at+size>bytes.length)fail('format');at+=size;}
 if(at!==bytes.length||!moov)fail('format');
 return Buffer.concat([bytes,u32(24+xmp.length),Buffer.from('uuid'),UUID_XMP,xmp]);
}
const writers={'image/png':png,'image/jpeg':jpeg,'image/webp':webp,'audio/wav':wav,'audio/mpeg':mp3,'video/mp4':mp4};
export const canLabel=mimeType=>Object.hasOwn(writers,mimeType);
export const hasXMP=bytes=>bytes.includes('W5M0MpCehiHzreSzNTczkc9d')||bytes.includes('adobe:ns:meta/');
/** Content Credentials live in a JUMBF box whose label is "c2pa". */
export const hasCredentials=bytes=>bytes.includes('jumb')&&bytes.includes('jumdc2pa');
/** Add the label without touching a pixel or a sample. Existing metadata is never replaced. */
export function addLabel(bytes,mimeType,record){if(!canLabel(mimeType))fail('format');if(hasXMP(bytes))fail('existing-metadata');return writers[mimeType](bytes,xmpPacket(record));}
