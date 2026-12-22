import React from 'react';
import {describeCredentials,validateAIRecord} from './ai-record.mjs';

const when=value=>new Date(value).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
/** State the model, date and approval of one AI result, and what its file carries. */
export function AIResultRecord({result,className=''}){
 const record=validateAIRecord(result.aiRecord),model=record?.model||result.model,date=record?.createdAt||result.createdAt;
 return <p className={className} role="group" aria-label="How this was made">
  Made with AI · {model} · {when(date)}<br/>
  {record?.approval?`One request approved by a person · ${when(record.approval.at)}`:'Approval was not recorded'}<br/>
  {describeCredentials(result.credentials)}
 </p>;
}
