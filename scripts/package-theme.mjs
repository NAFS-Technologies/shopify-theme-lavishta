import { sourceOnly } from './build-style-bundle.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = path.resolve(import.meta.dirname, '..');
const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const target = path.join(root, 'dist', `Lavishta-${version}.zip`);
const themeDirs=['assets','blocks','config','layout','locales','sections','snippets','templates'];
// Fail closed if a source stylesheet becomes referenced by deployed code.
for (const dir of themeDirs) for (const entry of fs.readdirSync(path.join(root,dir),{recursive:true})) {
  const file=path.join(root,dir,entry);
  if(!fs.statSync(file).isFile()||!['.liquid','.json','.js','.css'].includes(path.extname(file)))continue;
  if(dir==='assets'&&sourceOnly.includes(path.basename(file)))continue;
  const source=fs.readFileSync(file,'utf8');
  // Bundle headers and component styles can mention their authored sources.
  const stripCssComments = css => css.replace(/\/\*[\s\S]*?\*\//g,'');
  const data=file.endsWith('.css') ? stripCssComments(source) :
    source.replace(/{%-?\s*stylesheet\s*-?%}[\s\S]*?{%-?\s*endstylesheet\s*-?%}/g, stripCssComments);
  for(const name of sourceOnly)if(data.includes(name))throw Error('Source-only stylesheet is referenced by '+file+': '+name);
}
fs.mkdirSync(path.dirname(target), { recursive: true });
// Only Shopify theme directories and their license notices enter the ZIP.
// Python's standard library keeps packaging independent of platform zip binaries.
execFileSync('python3', ['-c', `
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import sys, json
root, target = Path(sys.argv[1]), Path(sys.argv[2])
source_only = set(json.loads(sys.argv[3]))
with ZipFile(target, 'w', ZIP_DEFLATED, compresslevel=9) as archive:
    for name in ['assets','blocks','config','layout','locales','sections','snippets','templates']:
        for file in sorted((root / name).rglob('*')):
            if file.is_file() and not file.name.startswith('.') and file.suffix in ['.liquid','.json','.css','.js','.svg','.webp','.png','.jpg','.jpeg','.gif','.woff','.woff2']:
                if file.name in ['package.json','jsconfig.json'] or (name == 'assets' and file.name in source_only):
                    continue
                archive.write(file, str(file.relative_to(root)))
    archive.write(root / 'LICENSE.md', 'LICENSE.md')
    archive.write(root / 'FONT-LICENSES.txt', 'FONT-LICENSES.txt')
with ZipFile(target) as archive:
    assert archive.testzip() is None
    assert 'layout/theme.liquid' in archive.namelist()
    assert all(not entry.startswith(('node_modules/','tests/','scripts/','docs/','.git/')) for entry in archive.namelist())
    print(f'{target.name}: {len(archive.namelist())} files, {target.stat().st_size:,} bytes; ZIP integrity verified.')
`, root, target, JSON.stringify(sourceOnly)], { stdio: 'inherit' });
