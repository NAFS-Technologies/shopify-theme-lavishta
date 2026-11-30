/** Search actual merchant FAQ content without network requests or hidden content guesses. */
export function faqMatches(text,query) {
 const normalize=value=>String(value??'').normalize('NFKC').toLocaleLowerCase().replace(/\s+/g,' ').trim();
 const haystack=normalize(text);
 return normalize(query).split(' ').every(term=>haystack.includes(term));
}
if(typeof window!=='undefined'&&!customElements.get('lv-faq-search')){
 class FaqSearch extends HTMLElement {
  connectedCallback(){
   this.controller?.abort();this.controller=new AbortController();const {signal}=this.controller;
   this.input=this.querySelector('[data-lv-faq-input]');
   this.questions=[...this.querySelectorAll('[data-lv-faq-question]')];
   this.count=this.querySelector('[data-lv-faq-count]');this.empty=this.querySelector('[data-lv-faq-empty]');
   if(!this.input||!this.questions.length)return;
   this.querySelector('[data-lv-faq-tools]')?.removeAttribute('hidden');
   this.input.addEventListener('input',()=>this.update(),{signal});
   this.querySelector('[data-lv-faq-clear]')?.addEventListener('click',()=>{this.input.value='';this.update();this.input.focus()},{signal});
   this.update();
  }
  disconnectedCallback(){this.controller?.abort()}
  update(){
   const query=this.input.value;let count=0;
   this.questions.forEach(question=>{const match=faqMatches(question.textContent,query);question.hidden=!match;if(match)count++});
   if(this.count)this.count.textContent=query.trim()?(this.dataset.resultLabel||'__COUNT__ matching questions').replace('__COUNT__',String(count)):'';
   if(this.empty)this.empty.hidden=count!==0;
  }
 }
 customElements.define('lv-faq-search',FaqSearch);
}
