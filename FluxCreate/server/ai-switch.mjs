import {AsyncLocalStorage} from 'node:async_hooks';
import {mkdir,rm,writeFile} from 'node:fs/promises';
import {statSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

export const AI_OFF='AI is turned off. Turn it on in General settings to use it.';
const COOKIE='__Host-fluxcreate_ai',YEAR=31536000,browser=new AsyncLocalStorage();
const switchFile=()=>process.env.FLUXCREATE_AI_SWITCH_FILE||fileURLToPath(new URL('../.data/ai-off',import.meta.url));
const cookieOff=req=>(req.headers.cookie||'').split(';').some(part=>part.trim()===COOKIE+'=off');

/** A hosted server has no computer of its own to ask, so each request carries the switch of its browser. */
export const withBrowserSwitch=(req,work)=>browser.run({on:!cookieOff(req)},work);

/**
 * Whether AI may be used right now. Locally one small file turns it off for every studio, connected tool and
 * background workflow on this computer. It is read each time, so a change needs no restart.
 */
export function readAISwitch(){
 if(process.env.FLUXCREATE_AI?.trim().toLowerCase()==='off')return{on:false,scope:'server',locked:true};
 const mine=browser.getStore();if(mine)return{on:mine.on,scope:'browser',locked:false};
 // A file that cannot be checked counts as off: a person who turned AI off must never be ignored.
 let on=false;try{statSync(switchFile());}catch(error){on=error.code==='ENOENT';}
 return{on,scope:'computer',locked:false};
}
/** The status every studio already shows when AI cannot be used. */
export const offStatus=()=>readAISwitch().on?undefined:{available:false,off:true,reason:AI_OFF};

export async function setAISwitch(on){
 const file=switchFile();if(on)return void await rm(file,{force:true});
 await mkdir(path.dirname(file),{recursive:true});await writeFile(file,'');
}
/** Change the switch for the person who asked, and return the new state. */
export async function changeAISwitch(res,on,hosted){
 if(!hosted){await setAISwitch(on);return readAISwitch();}
 keepBrowserSwitch(res,on);return{on,scope:'browser',locked:false};
}
/** Browsers drop old cookies, so an off switch is renewed whenever settings are read. */
export function keepBrowserSwitch(res,on){res.setHeader('Set-Cookie',`${COOKIE}=${on?'':'off'}; Path=/; HttpOnly; SameSite=Strict; Secure; Max-Age=${on?0:YEAR}`);}
