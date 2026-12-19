/** Cascade-preserving route variants.
 * Only explicit route constraints and verified template-locked class roots
 * can remove a rule. Unrestricted merchant sections and ambiguous selector
 * functions stay shared. The complete bundle is always available to the editor.
 * Keep original rule ordering and all custom-property tokens.
 */
export const routeNames = ["index","collection","product","search","cart","page","blog","article","list-collections","policy","404"];
const scopeRoots = {
  "lv-home-collection-tabs": "index",
  "lv-home-destinations": "index",
  "lv-home-faq": "index",
  "lv-page-search-head": "search",
  "lv-page-search-heading": "search",
  "lv-page-search-summary": "search",
  "lv-page-search-field": "search",
  "lv-page-search-discover": "search",
  "lv-page-search-empty": "search",
  "lv-page-search-results": "search",
  // These roots belong to the main collection and search result sections.
  // Search-row cards are also rendered by the sitewide predictive search.
  "lv-page-catalog-results": ["collection", "search"],
  "lv-page-catalog-shortcuts": "collection",
  "lv-page-shortcut-label": "collection",
  "lv-page-bag": "cart",
  "lv-page-bag-section": "cart",
  "lv-page-bag-heading": "cart",
  "lv-page-bag-caption": "cart",
  "lv-page-bag-summary": "cart",
  "lv-page-bag-items": "cart",
  "lv-purevea-cart__breadcrumb": "cart",
  "lv-product-photo-faq": "product",
  "lv-product-ingredients": "product",
  // Only product-information passes full_product_page. Featured products
  // and quick shop use the generic product-information classes.
  "lv-page-pdp": "product",
  "lv-page-pdp-grid": "product",
  "lv-page-pdp-gallery": "product",
  "lv-editorial-product": "product",
  "lv-sample-picker": "cart",
  "lv-collection-campaign": "collection",
  "lv-home-skin-discovery": "index",
  "lv-home-campaign-gallery": "index",
  "lv-page-account-layout": "page",
  "lv-page-account-primary": "page",
  "lv-page-account-links": "page",
  "lv-page-account-primary__icon": "page",
  "lv-page-account-arrow": "page",
  "lv-page-account": "page",
  "lv-page-contact": "page",
  "lv-page-contact-head": "page",
  "lv-page-contact-layout": "page",
  "lv-page-contact-form": "page",
  "lv-page-contact-fields": "page",
  "lv-page-contact-help": "page",
  "lv-lookbook": "page"
};
function scanTop(source,delimiter){let result=[],start=0,par=0,br=0,brace=0,q='';for(let i=0;i<source.length;i++){const c=source[i];if(c==='\\'){i++;continue}if(q){if(c===q)q='';continue}if(c==='"'||c==="'"){q=c;continue}if(c==='/'&&source[i+1]==='*'){const end=source.indexOf('*/',i+2);if(end<0)throw Error('Unclosed CSS comment');i=end+1;continue}if(c==='(')par++;else if(c===')')par--;else if(c==='[')br++;else if(c===']')br--;else if(c==='{'&&!par&&!br)brace++;else if(c==='}'&&!par&&!br)brace--;else if(c===delimiter&&!par&&!br&&!brace){result.push(source.slice(start,i));start=i+1}}result.push(source.slice(start));return result}
function selectorTop(selector){let plain='',attrs='',q='',par=0,br=0;for(let i=0;i<selector.length;i++){const c=selector[i];if(c==='\\'){if(!par){attrs+=selector.slice(i,i+2);if(!br)plain+=selector.slice(i,i+2)}i++;continue}if(q){if(!par){attrs+=c;if(!br)plain+=c}if(c===q)q='';continue}if(c==='"'||c==="'"){q=c;if(!par){attrs+=c;if(!br)plain+=c}continue}if(c==='/'&&selector[i+1]==='*'){const end=selector.indexOf('*/',i+2);if(end<0)throw Error('Unclosed selector comment');i=end+1;continue}if(c==='('&&!br){par++;continue}if(c===')'&&!br){par--;continue}if(c==='['&&!par){br++;attrs+=c;continue}if(c===']'&&!par){br--;attrs+=c;continue}if(!par){attrs+=c;if(!br)plain+=c}}return{plain,attrs}}
function selectorAllowed(selector,route,nativeNavigation){
  if ((!route && !nativeNavigation) || selector.includes('\\')) return true;
  const {plain,attrs}=selectorTop(selector);
  // Only positive, top-level page constraints are eligible; ambiguous :is(),
  // :not(), :has(), attribute values, and unrelated selectors stay shared.
  const routeAttrs = attrs.replace(/\[(?:"[^"]*"|'[^']*'|[^\]"'])*\]/g, attr =>
    attr === '[data-lv-navigation]' || /^\[data-(?:lv-page|template)\s*\^?=\s*['"][a-z0-9.-]+['"]\]$/.test(attr) ? attr : '[attr]');
  if (nativeNavigation && /#header-component\[data-lv-navigation\]/.test(routeAttrs)) return false;
  if (!route) return true;
  for(const match of routeAttrs.matchAll(/(?:^|[>+~\s])(?:body[^>+~\s]*\[data-lv-page\s*=\s*['"]([a-z0-9-]+)['"]\]|main\[data-template\s*\^?=\s*['"]([a-z0-9-]+)(?:\.[^'"]+)?['"]\])/g)){
    const page = match[1] || match[2];
    if (routeNames.includes(page) && page !== route) return false;
  }
  for (const [, className] of plain.matchAll(/\.([a-zA-Z_-][\w-]*)/g)) {
    const [root] = className.split(/__|--/);
    if (!Object.hasOwn(scopeRoots, root)) continue;
    const routes = scopeRoots[root];
    if (Array.isArray(routes) ? !routes.includes(route) : routes !== route) return false;
  }
  return true;
}
function minifyDeclarations(source){
  // Keep nested declaration blocks and custom-property tokens byte-for-byte
  // where their whitespace could be meaningful. Ordinary declaration leading
  // and trailing whitespace is grammar-insignificant.
  if(source.includes('{')||source.includes('}'))return source;
  const declarations = scanTop(source,';').map(raw=>{
    const m=/^\s*([-a-zA-Z_][\w-]*)\s*:([\s\S]*)$/.exec(raw);
    if(!m)return raw.trim();
    if(m[1].startsWith('--')||m[2].includes('\\'))return raw.trimStart();
    return m[1]+':'+m[2].trim();
  });
  if (declarations.at(-1) === '') declarations.pop();
  return declarations.join(';');
}
export function optimizeStylesheet(source,route=null,{nativeNavigation=false}={}){
  let out='',i=0;
  while(i<source.length){
    while(i<source.length&&/\s/.test(source[i]))i++;
    if(i===source.length)break;
    if(source.startsWith('/*',i)){const end=source.indexOf('*/',i+2);if(end<0)throw Error('Unclosed CSS comment');out+=source.slice(i,end+2)+'\n';i=end+2;continue}
    const start=i;let q='',par=0,br=0,open=-1;
    for(;i<source.length;i++){const c=source[i];if(c==='\\'){i++;continue}if(q){if(c===q)q='';continue}if(c==='"'||c==="'"){q=c;continue}if(c==='/'&&source[i+1]==='*'){const end=source.indexOf('*/',i+2);if(end<0)throw Error('Unclosed CSS comment');i=end+1;continue}if(c==='(')par++;else if(c===')')par--;else if(c==='[')br++;else if(c===']')br--;else if(c==='{'&&!par&&!br){open=i;break}}
    if(open<0)throw Error('Unrecognized CSS rule: '+source.slice(start,start+60));
    let depth=1;q='';
    for(i=open+1;i<source.length;i++){const c=source[i];if(c==='\\'){i++;continue}if(q){if(c===q)q='';continue}if(c==='"'||c==="'"){q=c;continue}if(c==='/'&&source[i+1]==='*'){const end=source.indexOf('*/',i+2);if(end<0)throw Error('Unclosed CSS comment');i=end+1;continue}if(c==='{')depth++;else if(c==='}'&&--depth===0)break}
    if(depth!==0)throw Error('Unbalanced CSS rule');
    const header=source.slice(start,open).trim(),body=source.slice(open+1,i);
    if(/^\s*@(media|supports|container|starting-style)\b/i.test(header)){
      const inner=optimizeStylesheet(body,route,{nativeNavigation});
      // Retain empty groups too: source order and CSSOM structure remain
      // identical in the unfiltered bundle.
      if((!route&&!nativeNavigation)||inner.trim())out+=header+'{'+inner+'}\n';
    }else if(/^@(?:-webkit-)?keyframes\b/i.test(header)){
      out+=header+'{'+optimizeStylesheet(body)+'}\n';
    }else if(header.startsWith('@'))out+=header+'{'+body+'}\n';
    else {
      const selectors = scanTop(header, ',');
      if (selectors.some(selector => selectorAllowed(selector, route, nativeNavigation))) {
        out += selectors.map(selector => selector.trim()).join(',') + '{' + minifyDeclarations(body) + '}\n';
      }
    }
    i++;
  }
  return out;
}
