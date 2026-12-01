import { hasComparisonDifference } from './lavishta-premium-model.js';
const comparisonFields = new Map([['Brand','ব্র্যান্ড'],['Price','মূল্য'],['Category','ক্যাটাগরি'],['Skin types','ত্বকের ধরন'],['Concerns','ত্বকের সমস্যা'],['Key ingredients','প্রধান উপাদান'],['Texture','টেক্সচার'],['Size','পরিমাণ'],['Availability','স্টক']]);
export function renderComparison(products,{element,copy,config,state}) {
    const table = element('table', 'lv-comparison-table');
    table.append(element('caption', 'visually-hidden', copy('Compare selected beauty products','নির্বাচিত বিউটি পণ্যের তুলনা')));
    const data = products.map((product) => product.querySelector('template[data-lv-comparison]')?.content);
    const head = document.createElement('thead');
    const headerRow = document.createElement('tr');
    const label = element('th', '', copy('Product','পণ্য'));
    label.scope = 'col';
    headerRow.append(label);
    data.forEach((product) => {
      const cell = document.createElement('th');
      cell.scope = 'col';
      const heading = product?.querySelector('[data-lv-product-heading]');
      if (heading) cell.append(heading.cloneNode(true));
      headerRow.append(cell);
    });
    head.append(headerRow);
    table.append(head);
    const body = document.createElement('tbody');
    for (const [field, translated] of comparisonFields) {
      const row = document.createElement('tr');
      const name = element('th', '', copy(field, translated));
      name.scope = 'row';
      row.append(name);
      const values = data.map(product => product?.querySelector(`[data-lv-field="${field}"]`)?.textContent || copy('Not specified','উল্লেখ নেই'));
      values.forEach(value => row.append(element('td', '', value)));
      if (!hasComparisonDifference(values)) row.dataset.lvSame = 'true';
      body.append(row);
    }
    table.append(body);
    if (products.length < 2 || config.compareDifferences === 'false') return table;
    const wrapper = element('div','lv-comparison-wrap');
    const controls = element('div','lv-comparison-tools');
    const toggle = element('button','lv-comparison-toggle',copy('Differences only','শুধু পার্থক্য'));
    toggle.type = 'button';
    const note = element('p','lv-comparison-note',copy('No differences in the displayed fields.','প্রদর্শিত তথ্যের মধ্যে কোনো পার্থক্য নেই।'));
    note.setAttribute('role','status');
    const refresh = () => {
      toggle.setAttribute('aria-pressed', String(Boolean(state.differencesOnly)));
      const same = [...body.querySelectorAll('[data-lv-same]')];
      same.forEach(row => row.hidden = Boolean(state.differencesOnly));
      note.hidden = !state.differencesOnly || same.length !== body.children.length;
    };
    toggle.addEventListener('click', () => { state.differencesOnly = !state.differencesOnly; refresh(); });
    controls.append(toggle,note);
    wrapper.append(controls,table);
    refresh();
    return wrapper;
  }
