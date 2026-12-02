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
   this.topic='';
   const topics=this.querySelector('[data-lv-faq-topics]');
   if(topics){
    const available=new Set(this.questions.map(question=>question.dataset.topic));
    const choices=[...topics.querySelectorAll('[data-lv-faq-topic]')];
    const select=this.querySelector('[data-lv-faq-select]');
    for(const choice of choices)choice.hidden=Boolean(choice.dataset.lvFaqTopic&&!available.has(choice.dataset.lvFaqTopic));
    if(select)for(const option of select.options)option.hidden=Boolean(option.value&&!available.has(option.value));
    if(choices.some(choice=>choice.dataset.lvFaqTopic&&!choice.hidden)){
     topics.removeAttribute('inert');
     select?.closest('[data-lv-faq-select-wrap]')?.removeAttribute('inert');
    }
    const selectTopic=topic=>{
     this.topic=topic;
     for(const item of choices)item.setAttribute('aria-pressed',String(item.dataset.lvFaqTopic===topic));
     if(select)select.value=topic;
     this.update();
    };
    topics.addEventListener('click',event=>{
     const choice=event.target.closest('[data-lv-faq-topic]');
     if(choice)selectTopic(choice.dataset.lvFaqTopic);
    },{signal});
    select?.addEventListener('change',()=>selectTopic(select.value),{signal});
    const active=choices.find(choice=>!choice.hidden&&choice.getAttribute('aria-pressed')==='true');
    this.topic=active?.dataset.lvFaqTopic||'';
    if(select)select.value=this.topic;
   }
   this.querySelector('[data-lv-faq-tools]')?.removeAttribute('inert');
   this.input.addEventListener('input',()=>this.update(),{signal});
   this.querySelector('[data-lv-faq-clear]')?.addEventListener('click',()=>{this.input.value='';this.update();this.input.focus({preventScroll:true})},{signal});
   this.update();
  }
  disconnectedCallback(){this.controller?.abort()}
  update(){
   const query=this.input.value;let count=0;
   this.questions.forEach(question=>{
    const match=(!this.topic||question.dataset.topic===this.topic)&&faqMatches(question.textContent,query);
    question.hidden=!match;
    if(match)count++;
   });
   const message=query.trim()||this.topic?(this.dataset.resultLabel||'__COUNT__ matching questions').replace('__COUNT__',String(count)):'';
   if(this.count&&this.count.textContent!==message)this.count.textContent=message;
   if(this.empty)this.empty.hidden=count!==0;
  }
 }
 customElements.define('lv-faq-search',FaqSearch);
}
