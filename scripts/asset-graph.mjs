import fs from 'node:fs';
import path from 'node:path';

export function staticAssetGraph(root,entryNames,aliases){
  const visited=new Set(),missing=new Set(),dynamic=new Set();
  function resolve(name){
    if(name.startsWith('./'))return name.slice(2);
    return aliases[name]||null;
  }
  function visit(name){
    if(!name||visited.has(name))return;
    const file=path.join(root,name);
    if(!fs.existsSync(file)){missing.add(name);return}
    visited.add(name);
    const code=fs.readFileSync(file,'utf8');
    // Static ESM imports may span multiple lines. Strip block comments so
    // JSDoc import() types do not masquerade as runtime dependencies.
    const source=code.replace(/\/\*[\s\S]*?\*\//g,'').replace(/^\s*\/\/.*$/gm,'');
    const imports=source.matchAll(/^\s*(?:import|export)\s+(?:(?:[\s\S]*?)\s+from\s+)?['"]([^'"]+)['"]\s*;?/gm);
    for(const match of imports){const asset=resolve(match[1]);if(asset)visit(asset);else if(match[1].startsWith('@'))missing.add(match[1])}
    for(const match of source.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)){
      const asset=resolve(match[1]);if(asset)dynamic.add(asset);
    }
  }
  for(const name of entryNames)visit(name);
  const assets=[...visited].sort();
  return {assets,missing:[...missing].sort(),dynamic:[...dynamic].filter(name=>!visited.has(name)).sort(),bytes:assets.reduce((sum,name)=>sum+fs.statSync(path.join(root,name)).size,0)};
}

export function headAssetGraph(root,scriptSource,layoutSource,route){
  const aliases=Object.fromEntries([...scriptSource.matchAll(/"([^"]+)"\s*:\s*"\{\{\s*'([^']+\.js)'\s*\|\s*asset_url\s*\}\}"/g)].map(m=>[m[1],m[2]]));
  const head=scriptSource+'\n'+layoutSource;
  const stack=[],entryNames=new Set();
  // Recognize all current route gates. Merchant flags are conservatively
  // considered enabled. Ignore editor-only entry points for storefront graphs.
  function allowed(expression){
    if(/request\.design_mode/.test(expression)&&!/page_type|template/.test(expression))return false;
    const types=[...expression.matchAll(/(?:request\.page_type|template(?:\.name)?)\s*==\s*'([^']+)'/g)].map(m=>m[1]);
    if(types.length)return types.includes(route);
    return true;
  }
  for(const line of head.split('\n')){
    for(const m of line.matchAll(/\{%-?\s*(if|unless|endif|endunless)\b([^%]*?)%-?\}/g)){
      if(m[1].startsWith('end'))stack.pop();
      else stack.push(m[1]==='unless'?!allowed(m[2]):allowed(m[2]));
    }
    if(stack.some(value=>!value))continue;
    for(const m of line.matchAll(/(?:src|href)="\{\{\s*'([^']+\.js)'\s*\|\s*asset_url\s*\}\}"/g))entryNames.add(m[1]);
  }
  return {entries:[...entryNames].sort(),...staticAssetGraph(root,entryNames,aliases)};
}
