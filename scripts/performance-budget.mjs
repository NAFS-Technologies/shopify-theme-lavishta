/** Source and compression budget; not a substitute for real-store CWV. */
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync, brotliCompressSync } from 'node:zlib';
import { commonStyles, commonBundle } from './build-style-bundle.mjs';
const root = path.resolve(import.meta.dirname, '..', 'assets');
const measure = name => {
  const data = fs.readFileSync(path.join(root, name));
  return { bytes: data.length, gzip: gzipSync(data).length, brotli: brotliCompressSync(data).length };
};
const original = commonStyles.map(measure).reduce((sum, entry) => Object.fromEntries(Object.keys(entry).map(key => [key, sum[key] + entry[key]])), { bytes: 0, gzip: 0, brotli: 0 });
const bundle = measure(commonBundle);
const motion = measure('lavishta-purevea-motion.css');
const report = { scope: 'Common CSS source and offline compression estimates only; not live transfer or timings', original: { requests: commonStyles.length + 1, ...Object.fromEntries(Object.keys(original).map(key => [key, original[key] + motion[key]])) }, optimized: { requests: 2, ...Object.fromEntries(Object.keys(bundle).map(key => [key, bundle[key] + motion[key]])) } };
console.log(JSON.stringify(report, null, 2));
if (bundle.bytes >= original.bytes || bundle.gzip >= original.gzip) throw new Error('Common CSS bundle exceeds original budget');
