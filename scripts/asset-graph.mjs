import fs from 'node:fs';
import path from 'node:path';

export function staticAssetGraph(root,entryNames,aliases){
  const visited=new Set(),missing=new Set(),dynamic=new Set(),external=new Set();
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
    const imports=source.matchAll(/^\s*(?:import\s+(?:[\w$*,{}\s]+from\s*)?|export\s+(?:\*|\{[^}]*\})(?:\s+as\s+\w+)?\s+from\s*)['"]([^'"]+)['"]\s*;?/gm);
    for(const match of imports){const asset=resolve(match[1]);if(asset?.startsWith('https://'))external.add(asset);else if(asset)visit(asset);else if(match[1].startsWith('@'))missing.add(match[1])}
    for(const match of source.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)){
      const asset=resolve(match[1]);if(asset?.startsWith('https://'))external.add(asset);else if(asset)dynamic.add(asset);
    }
  }
  for(const name of entryNames)visit(name);
  const assets=[...visited].sort();
  return {assets,missing:[...missing].sort(),external:[...external].sort(),dynamic:[...dynamic].filter(name=>!visited.has(name)).sort(),bytes:assets.reduce((sum,name)=>sum+fs.statSync(path.join(root,name)).size,0)};
}

export function headAssetGraph(root,scriptSource,layoutSource,route,settings={}){
  const aliases=Object.fromEntries([...scriptSource.matchAll(/"([^"]+)"\s*:\s*"\{\{\s*'([^']+\.js)'\s*\|\s*asset_url\s*\}\}"/g)].map(m=>[m[1],m[2]]));
  for(const m of scriptSource.matchAll(/"([^"]+)"\s*:\s*"(https:\/\/[^"]+)"/g))aliases[m[1]]=m[2];
  const head=scriptSource+'\n'+(layoutSource.split('<head>')[1]?.split('</head>')[0]||layoutSource);
  const stack=[],entryNames=new Set();
  function value(token){
    if(token==='request.design_mode')return false;
    if(['request.page_type','template.name','template'].includes(token))return route;
    if(token.startsWith('settings.'))return settings[token.slice(9)]??true;
    if(/^['"]/.test(token))return token.slice(1,-1);
    if(token==='true'||token==='false')return token==='true';
    if(token==='blank')return '';
    if(/^\d+$/.test(token))return Number(token);
    return undefined;
  }
  function allowed(expression){
    // Liquid evaluates operators from right to left.
    const logical=/^(.+?)\s+(and|or)\s+(.+)$/.exec(expression.trim());
    if(logical)return logical[2]==='and'?allowed(logical[1])&&allowed(logical[3]):allowed(logical[1])||allowed(logical[3]);
    const comparison=/^(.+?)\s*(==|!=|>=|<=|>|<)\s*(.+)$/.exec(expression.trim());
    if(comparison){
      const a=value(comparison[1].trim()),b=value(comparison[3].trim());
      if(a===undefined||b===undefined)return true;
      return {'==':a===b,'!=':a!==b,'>':a>b,'<':a<b,'>=':a>=b,'<=':a<=b}[comparison[2]];
    }
    return value(expression.trim())!==false;
  }
  // Process conditions and asset references in source order, including
  // one-line Liquid conditionals around script tags.
  const tokens=head.matchAll(/\{%-?\s*(if|unless|endif|endunless)\b([^%]*?)%-?\}|(?:src|href)="\{\{\s*'([^']+\.js)'\s*\|\s*asset_url\s*\}\}"/g);
  for(const token of tokens){
    if(token[1]){
      if(token[1].startsWith('end'))stack.pop();
      else stack.push(token[1]==='unless'?!allowed(token[2]):allowed(token[2]));
    }else if(!stack.includes(false))entryNames.add(token[3]);
  }
  return {entries:[...entryNames].sort(),...staticAssetGraph(root,entryNames,aliases)};
}
