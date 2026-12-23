import React from 'react';
import {Trash2} from 'lucide-react';
export const when=value=>{const d=new Date(value);return value&&Number.isFinite(+d)?d.toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'}):'';};
// Each repair stays separate from the photo, so it can be hidden or taken away at any time.
export function RepairList({repairs,disabled,onChange}){
  return <section className="depth repairs" aria-label="Repairs"><header><h3>Repairs</h3></header><p>The original photo is untouched underneath.</p>
    <ul>{repairs.map((r,i)=>{const name=r.request||'Removed';return <li key={r.id}><label><input type="checkbox" checked={r.enabled} disabled={disabled} aria-label={`Show repair ${i+1}: ${name}`} onChange={()=>onChange(repairs.map(o=>o.id===r.id?{...o,enabled:!o.enabled}:o))}/><span>{name}</span></label><button type="button" aria-label={`Take away repair ${i+1}: ${name}`} title="Take away" disabled={disabled} onClick={()=>onChange(repairs.filter(o=>o.id!==r.id))}><Trash2 size={14}/></button><small>{[r.model,when(r.createdAt),r.approvedAt&&`approved by you ${when(r.approvedAt)}`].filter(Boolean).join(' · ')}</small></li>;})}</ul>
  </section>;
}
