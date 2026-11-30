import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { parse, printParseErrorCode } from 'jsonc-parser';

const root = path.resolve(import.meta.dirname, '..');
const problems = [];
let settingsChecked = 0;
const directories = ['assets', 'blocks', 'config', 'layout', 'locales', 'sections', 'snippets', 'templates'];
const files = directories.flatMap((directory) => fs.readdirSync(path.join(root, directory), { recursive: true }).map((name) => path.join(directory, name))).filter((file) => fs.statSync(path.join(root, file)).isFile());
const json = (text, name) => {
  const errors = [];
  const result = parse(text, errors, { allowTrailingComma: true });
  for (const error of errors) problems.push(`${name}: ${printParseErrorCode(error.error)} at ${error.offset}`);
  return result;
};
const schemas = new Map();
for (const file of files) {
  const text = fs.readFileSync(path.join(root, file), 'utf8');
  if (file.endsWith('.json')) json(text, file);
  if (file.endsWith('.liquid')) {
    const match = text.match(/{%-?\s*schema\s*-?%}([\s\S]*?){%-?\s*endschema\s*-?%}/);
    if (match) schemas.set(file, json(match[1], file));
  }
  if (file.startsWith('assets/lavishta') && file.endsWith('.js')) {
    const result = spawnSync(process.execPath, ['--check', path.join(root, file)], { encoding: 'utf8' });
    if (result.status !== 0) problems.push(`${file}: ${result.stderr}`);
  }
}

function validateValues(values = {}, definitions = [], context) {
  const byId = new Map(definitions.filter((definition) => definition.id).map((definition) => [definition.id, definition]));
  for (const [id, value] of Object.entries(values)) {
    const definition = byId.get(id);
    if (!definition) {
      // Shopify serializes opaque platform and dynamic binding keys in native settings.
      if (id.startsWith('lv_') || context.includes('/lv-')) problems.push(`${context}: unknown setting ${id}`);
      continue;
    }
    settingsChecked++;
    if (typeof value === 'string' && value.includes('{{')) continue;
    if (definition.type === 'select' && value !== '' && !definition.options?.some((option) => option.value === value)) problems.push(`${context}.${id}: unsupported option ${value}`);
    if (definition.type === 'range' && (typeof value !== 'number' || value < definition.min || value > definition.max || Math.abs((value - definition.min) / (definition.step || 1) - Math.round((value - definition.min) / (definition.step || 1))) > .00001)) problems.push(`${context}.${id}: outside allowed range/step`);
    if (definition.type === 'checkbox' && typeof value !== 'boolean') problems.push(`${context}.${id}: must be boolean`);
    if (definition.type === 'number' && value !== '' && !Number.isFinite(value)) problems.push(`${context}.${id}: must be numeric`);
  }
}

function validateDefinitions(schema, context) {
  const ids = new Set();
  for (const setting of schema.settings || []) {
    if (!setting.id) continue;
    if (ids.has(setting.id)) problems.push(`${context}: duplicate setting ${setting.id}`);
    ids.add(setting.id);
    if ('default' in setting) validateValues({ [setting.id]: setting.default }, [setting], context);
  }
  for (const block of schema.blocks || []) if (block.settings) validateDefinitions(block, `${context}/${block.type}`);
}

function validateBlocks(blocks = {}, order = [], parentSchema, context) {
  for (const id of order) if (!blocks[id]) problems.push(`${context}: missing ordered block ${id}`);
  if (new Set(order).size !== order.length) problems.push(`${context}: duplicate block order entries`);
  for (const [id, block] of Object.entries(blocks)) {
    if (block.type?.startsWith('shopify://')) continue;
    const schema = parentSchema?.blocks?.find((definition) => definition.type === block.type) || schemas.get(`blocks/${block.type}.liquid`);
    if (!schema) { problems.push(`${context}/${id}: missing block type ${block.type}`); continue; }
    validateValues(block.settings, schema.settings, `${context}/${id}`);
    validateBlocks(block.blocks, block.block_order, schema, `${context}/${id}`);
    if (!block.static && !order.includes(id)) problems.push(`${context}/${id}: block missing from block_order`);
  }
}

for (const [file, schema] of schemas) {
  if (!schema) continue;
  if ((file.includes('/lv-')) && schema.name.length > 25) problems.push(`${file}: section/block name exceeds 25 characters`);
  validateDefinitions(schema, file);
}
const globalSchemas = json(fs.readFileSync(path.join(root, 'config/settings_schema.json'), 'utf8'), 'settings_schema');
for (const schema of globalSchemas) validateDefinitions(schema, 'config/settings_schema.json');
const globalSettings = globalSchemas.flatMap((schema) => schema.settings || []);
const settingsData = json(fs.readFileSync(path.join(root, 'config/settings_data.json'), 'utf8'), 'settings_data');
validateValues(settingsData.current, globalSettings, 'config/settings_data.json');
for (const file of files.filter((file) => /^(templates|sections)\/.+\.json$/.test(file))) {
  const template = json(fs.readFileSync(path.join(root, file), 'utf8'), file);
  if (!template?.sections) continue;
  for (const id of template.order || []) if (!template.sections[id]) problems.push(`${file}: missing ordered section ${id}`);
  if (new Set(template.order).size !== template.order?.length) problems.push(`${file}: duplicate section order entries`);
  for (const [id, section] of Object.entries(template.sections)) {
    const schema = schemas.get(`sections/${section.type}.liquid`);
    if (!schema) { problems.push(`${file}/${id}: missing section type ${section.type}`); continue; }
    validateValues(section.settings, schema.settings, `${file}/${id}`);
    validateBlocks(section.blocks, section.block_order, schema, `${file}/${id}`);
  }
}
const upstream = fs.readFileSync(path.join(root, 'LICENSE.md'), 'utf8');
if (!upstream.includes('Shopify Inc.') || !upstream.includes('services engagements')) problems.push('Missing original Horizon license');
if (problems.length) {
  console.error(problems.join('\n'));
  process.exitCode = 1;
} else console.log(`Validated ${files.length} theme files, ${schemas.size} Liquid schemas and ${settingsChecked} setting values. Custom JavaScript syntax passed.`);
