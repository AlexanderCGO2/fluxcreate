import {mkdir} from 'node:fs/promises';
import path from 'node:path';

// One schema for SQLite (local apps) and Postgres (hosted). Amounts are whole
// millionths of a US dollar and times are epoch milliseconds.
const SCHEMA=[
 `CREATE TABLE IF NOT EXISTS fluxcreate_ai_jobs(owner TEXT NOT NULL,id TEXT NOT NULL,state TEXT NOT NULL,fingerprint TEXT NOT NULL,created BIGINT NOT NULL,micros BIGINT NOT NULL,record TEXT NOT NULL,result TEXT,expires BIGINT,PRIMARY KEY(owner,id))`,
 `CREATE INDEX IF NOT EXISTS fluxcreate_ai_jobs_created ON fluxcreate_ai_jobs(owner,created)`,
 `CREATE TABLE IF NOT EXISTS fluxcreate_ai_limits(owner TEXT PRIMARY KEY,per_request BIGINT,per_day BIGINT,per_month BIGINT)`,
];
export const DAY=24*60*60*1000,MONTH=30*DAY;
export const DEFAULT_LIMITS=Object.freeze({perRequest:5_000_000,day:10_000_000,month:50_000_000});

async function sqlite(file){
 const {DatabaseSync}=await import('node:sqlite');if(file!==':memory:')await mkdir(path.dirname(file),{recursive:true});
 const db=new DatabaseSync(file);db.exec('PRAGMA busy_timeout=5000');if(file!==':memory:')db.exec('PRAGMA journal_mode=WAL');
 const query=([sql,params=[]])=>db.prepare(sql.replace(/\$(\d+)/g,'?$1')).all(...params);
 // Steps run without yielding to the event loop, so one process cannot interleave
 // two transactions; BEGIN IMMEDIATE excludes the other local app processes.
 return{async transaction(_owner,steps){db.exec('BEGIN IMMEDIATE');try{const run=steps();let step=run.next();while(!step.done)step=run.next(query(step.value));db.exec('COMMIT');return step.value;}catch(error){db.exec('ROLLBACK');throw error;}},async close(){db.close();}};
}
async function postgres(url){
 const {default:pg}=await import('pg'),pool=new pg.Pool({connectionString:url,max:4,idleTimeoutMillis:5000,connectionTimeoutMillis:8000,statement_timeout:15000});
 pool.on('error',()=>{});// An idle connection dropping is recovered on the next query.
 return{async transaction(owner,steps){
  const client=await pool.connect();let broken;
  try{await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['fluxcreate-ai:'+owner]);const run=steps();let step=run.next();while(!step.done){const [sql,params=[]]=step.value;step=run.next((await client.query(sql,params)).rows);}await client.query('COMMIT');return step.value;}
  catch(error){await client.query('ROLLBACK').catch(failure=>{broken=failure;});throw error;}finally{client.release(broken);}
 },async close(){await pool.end();}};
}
const optional=value=>value===null||value===undefined?null:Number(value);
const row=(value,now)=>value&&{id:value.id,state:value.state,fingerprint:value.fingerprint,created:Number(value.created),micros:Number(value.micros),record:JSON.parse(value.record),...(value.result&&Number(value.expires)>now?{result:JSON.parse(value.result)}:{})};

/** Durable AI job records. claim() is the only way to start one, and it is atomic. */
export async function openJobStore({file,url}={}){
 const db=url?await postgres(url):await sqlite(file),atomic=(owner,steps)=>db.transaction(owner,steps);
 try{await atomic('schema',function*(){for(const sql of SCHEMA)yield[sql];});}catch(error){await db.close();throw error;}
 function* readLimits(owner){const [found]=yield['SELECT per_request,per_day,per_month FROM fluxcreate_ai_limits WHERE owner=$1',[owner]];return found?{perRequest:optional(found.per_request),day:optional(found.per_day),month:optional(found.per_month)}:{...DEFAULT_LIMITS};}
 function* readSpend(owner,now){const [found]=yield['SELECT COALESCE(SUM(micros),0) AS month,COALESCE(SUM(CASE WHEN created>$2 THEN micros ELSE 0 END),0) AS day FROM fluxcreate_ai_jobs WHERE owner=$1 AND created>$3',[owner,now-DAY,now-MONTH]];return{day:Number(found.day),month:Number(found.month)};}
 /** held is what the same job already counts, so it is not counted twice. */
 function* checkLimits(owner,micros,now,held=0){
  const limits=yield* readLimits(owner),all=yield* readSpend(owner,now),spent={day:Math.max(0,all.day-held),month:Math.max(0,all.month-held)};
  const blocked=limits.perRequest!==null&&micros>limits.perRequest?'perRequest':limits.day!==null&&spent.day+micros>limits.day?'day':limits.month!==null&&spent.month+micros>limits.month?'month':undefined;
  return blocked?{blocked,limits,spent}:{};
 }
 return{
  /** Record a request and reserve its cost, or say why it must not be sent. */
  claim({owner,id,fingerprint,record,micros,now}){return atomic(owner,function*(){
   const [known]=yield['SELECT * FROM fluxcreate_ai_jobs WHERE owner=$1 AND id=$2',[owner,id]];if(known)return{created:false,existing:row(known,now)};
   const check=yield* checkLimits(owner,micros,now);if(check.blocked)return{created:false,...check};
   yield['UPDATE fluxcreate_ai_jobs SET result=NULL,expires=NULL WHERE owner=$1 AND expires<=$2',[owner,now]];
   yield['INSERT INTO fluxcreate_ai_jobs(owner,id,state,fingerprint,created,micros,record) VALUES($1,$2,$3,$4,$5,$6,$7)',[owner,id,'submitted',fingerprint,now,micros,JSON.stringify(record)]];
   return{created:true};
  });},
  /** Change what a running job may cost in total, before its next step is sent. */
  reserve({owner,id,micros,now}){return atomic(owner,function*(){
   const [known]=yield["SELECT micros FROM fluxcreate_ai_jobs WHERE owner=$1 AND id=$2 AND state='submitted'",[owner,id]];if(!known)throw Error('This job is not running.');
   const check=yield* checkLimits(owner,micros,now,Number(known.micros));if(check.blocked)return check;
   yield['UPDATE fluxcreate_ai_jobs SET micros=$3 WHERE owner=$1 AND id=$2',[owner,id,micros]];return{};
  });},
  /** Move a job forward. A completed job never changes again. */
  settle({owner,id,state,record,micros,result,expires}){return atomic(owner,function*(){
   const [known]=yield["SELECT * FROM fluxcreate_ai_jobs WHERE owner=$1 AND id=$2 AND state<>'completed'",[owner,id]];if(!known)return false;
   yield['UPDATE fluxcreate_ai_jobs SET state=$3,record=$4,micros=$5,result=$6,expires=$7 WHERE owner=$1 AND id=$2',[owner,id,state,JSON.stringify({...JSON.parse(known.record),...record}),micros??Number(known.micros),result===undefined?known.result:JSON.stringify(result),result===undefined?optional(known.expires):expires]];return true;
  });},
  get(owner,id,now){return atomic(owner,function*(){const [known]=yield['SELECT * FROM fluxcreate_ai_jobs WHERE owner=$1 AND id=$2',[owner,id]];return row(known,now);});},
  list(owner,{limit,before}){return atomic(owner,function*(){
   const found=yield['SELECT id,state,fingerprint,created,micros,record FROM fluxcreate_ai_jobs WHERE owner=$1 AND (created<$2 OR (created=$2 AND id<$3)) ORDER BY created DESC,id DESC LIMIT $4',[owner,before?.created??Number.MAX_SAFE_INTEGER,before?.id??'',limit]];return found.map(value=>row(value,0));
  });},
  spending(owner,now){return atomic(owner,function*(){return{limits:yield* readLimits(owner),spent:yield* readSpend(owner,now)};});},
  setLimits(owner,limits){return atomic(owner,function*(){yield['INSERT INTO fluxcreate_ai_limits(owner,per_request,per_day,per_month) VALUES($1,$2,$3,$4) ON CONFLICT(owner) DO UPDATE SET per_request=excluded.per_request,per_day=excluded.per_day,per_month=excluded.per_month',[owner,limits.perRequest,limits.day,limits.month]];});},
  close:()=>db.close(),
 };
}
