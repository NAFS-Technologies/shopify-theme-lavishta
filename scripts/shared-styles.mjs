/** Ordered CSS chunks: share asset URLs between pages, never reorder rules. */
import { optimizeStylesheet, routeNames } from './route-styles.mjs';
function topRules(source){let result=[],start=0,depth=0,q='',par=0,br=0;for(let i=0;i<source.length;i++){const c=source[i];if(c==='\\'){i++;continue}if(q){if(c===q)q='';continue}if(c==='"'||c==="'"){q=c;continue}if(c==='/'&&source[i+1]==='*'){const end=source.indexOf('*/',i+2);if(end<0)throw Error('Unclosed CSS comment');if(!depth&&!source.slice(start,i).trim())start=end+2;i=end+1;continue}if(c==='(')par++;else if(c===')')par--;else if(c==='[')br++;else if(c===']')br--;else if(!par&&!br&&c==='{')depth++;else if(!par&&!br&&c==='}'&&--depth===0){result.push(source.slice(start,i+1).trim());start=i+1}}if(source.slice(start).trim()||depth!==0||q)throw Error('Unrecognized CSS rule tail');return result}
function flatten(source,context=[]){return topRules(source).flatMap(rule=>{const brace=rule.indexOf('{'),header=rule.slice(0,brace).trim();return /^@(media|supports|container)\b/.test(header)?flatten(rule.slice(brace+1,-1),[...context,header]):[{rule,context}]})}
function serialize(atoms){let out='',context=[];for(const atom of atoms){let i=0;while(i<context.length&&i<atom.context.length&&context[i]===atom.context[i])i++;out+='}\n'.repeat(context.length-i);for(const header of atom.context.slice(i))out+=header+'{\n';context=atom.context;out+=atom.rule+'\n'}return out+'}\n'.repeat(context.length)}

function splitDeclarations(body){
  const declarations=[];let start=0,depth=0,quote='';
  for(let i=0;i<body.length;i++){
    const c=body[i];
    if(c==='\\'){i++;continue}
    if(quote){if(c===quote)quote='';continue}
    if(c==='"'||c==="'"){quote=c;continue}
    if(c==='(')depth++;
    else if(c===')')depth--;
    else if(c===';'&&!depth){declarations.push(body.slice(start,i));start=i+1}
  }
  declarations.push(body.slice(start));return declarations.filter(d=>d.trim());
}
export function consolidateDeclarations(atoms){
  const seen=new Set(),retained=[];
  let removed=0,removedRules=0;
  for(let index=atoms.length-1;index>=0;index--){
    const atom=atoms[index],brace=atom.rule.indexOf('{'),head=atom.rule.slice(0,brace);
    const body=atom.rule.slice(brace+1,-1);
    if(head.startsWith('@')||/[{}\\]/.test(body)||body.includes('/*')){
      retained.unshift(atom);continue;
    }
    const declarations=splitDeclarations(body),keep=[];
    for(let j=declarations.length-1;j>=0;j--){
      const d=declarations[j],canonical=d.trim();
      // Do not alter fallback values, custom-property whitespace or unknown syntax.
      if(!/^[a-zA-Z][a-zA-Z-]*\s*:\s*\S/.test(canonical)){keep.unshift(d);continue}
      const key=atom.context.join('\0')+'\0'+head+'\0'+canonical;
      if(seen.has(key)){removed++;continue}
      seen.add(key);keep.unshift(d);
    }
    if(!keep.length){removedRules++;continue}
    retained.unshift(keep.length===declarations.length?atom:{...atom,rule:head+'{'+keep.join(';')+';}'});
  }
  return {atoms:retained,removed,removedRules};
}

export function planSharedStyles(source){
  const atoms=flatten(source),last=new Map();
  // Exact same selector, declaration block and conditional context: the later
  // copy wins the same cascade, so the earlier copy cannot affect the result.
  // Never remove named at-rules, nested rules or custom conditional groups.
  const eligible=atom=>!atom.rule.startsWith('@')&&!atom.rule.slice(atom.rule.indexOf('{')+1,-1).includes('{');
  const key=atom=>atom.context.join('\0')+'\0'+atom.rule;
  atoms.forEach((atom,i)=>{if(eligible(atom))last.set(key(atom),i)});
  const deduped=atoms.filter((atom,i)=>!eligible(atom)||last.get(key(atom))===i);
  const consolidation=consolidateDeclarations(deduped);
  const unique=consolidation.atoms;
  const all=(1<<routeNames.length)-1,runs=[];
  for(const atom of unique){
    const mask=routeNames.reduce((m,route,i)=>m|(optimizeStylesheet(atom.rule,route).trim()?1<<i:0),0);
    const previous=runs.at(-1);
    if(previous?.mask===mask)previous.atoms.push(atom);else runs.push({mask,atoms:[atom]});
  }
  // Limit the extra requests: isolate at most three substantial exclusive
  // runs. Smaller runs remain in shared chunks. Never reorder any rule.
  const exclusive=new Set(runs.map((run,i)=>({i,mask:run.mask,bytes:serialize(run.atoms).length})).filter(r=>r.mask!==all&&r.mask!==0&&r.bytes>=1200).sort((a,b)=>b.bytes-a.bytes||a.i-b.i).slice(0,3).map(r=>r.i));
  const chunks=[];
  for(let i=0;i<runs.length;i++){
    const run=runs[i],mask=exclusive.has(i)?run.mask:all,previous=chunks.at(-1);
    if(previous?.mask===mask)previous.atoms.push(...run.atoms);else chunks.push({mask,atoms:[...run.atoms]});
  }
  return {duplicateRules:atoms.length-deduped.length,duplicateDeclarations:consolidation.removed,redundantRules:consolidation.removedRules,chunks:chunks.map((chunk,i)=>({
    asset:'lavishta-shared-'+String(i+1).padStart(2,'0')+'.css',
    routes:chunk.mask===all?null:routeNames.filter((_,j)=>chunk.mask&(1<<j)),
    css:serialize(chunk.atoms)
  }))};
}
export function stylesForRoute(manifest,route,designMode=false){return manifest.filter(chunk=>!chunk.routes||designMode||!routeNames.includes(route)||chunk.routes.includes(route)).map(chunk=>chunk.asset)}
export function renderStyleLoader(manifest){return "{%- comment -%} Generated by npm run build:styles. Preserve cascade order. {%- endcomment -%}\n"+manifest.map(chunk=>{const tag="{{ '"+chunk.asset+"' | asset_url | stylesheet_tag }}";if(!chunk.routes)return tag;const skip=routeNames.filter(route=>!chunk.routes.includes(route)).map(route=>"request.page_type == '"+route+"'").join(' or ');return "{%- if request.design_mode -%}\n  "+tag+"\n{%- else -%}\n  {%- unless "+skip+" -%}"+tag+"{%- endunless -%}\n{%- endif -%}"}).join("\n")+"\n"}
