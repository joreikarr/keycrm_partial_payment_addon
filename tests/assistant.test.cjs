const {test}=require('node:test');
const assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const fs=require('node:fs');
const script=fs.readFileSync(require('node:path').join(__dirname,'../keycrm-partial-payment.user.js'),'utf8');
const wait=()=>new Promise(r=>setTimeout(r,65));
function fixture(){
 const dom=new JSDOM('<body><div class="lead-card" data-id="42"><div class="lead-content"><div class="lead-client-name">Іван Петренко</div></div></div></body>',{url:'https://zulu.keycrm.app/app/leads',runScripts:'outside-only',pretendToBeVisual:true});
 const w=dom.window;w.CSS={escape:s=>s};w.Element.prototype.getClientRects=function(){return this.closest('[aria-hidden="true"]')?[]:[{}]};
 let copied='';Object.defineProperty(w.navigator,'clipboard',{value:{writeText:async s=>{copied=s}}});
 let data={data:[{id:42,manager_comment:'<p>Важлива нотатка</p><img src=x onerror="alert(1)"><script>bad()</script>'}]};
 w.fetch=async()=>({ok:true,url:'https://zulu.api.keycrm.app/api/leads',clone:()=>({json:async()=>data})});
 w.eval(script);
 return{dom,w,copied:()=>copied,setData:v=>{data=v}};
}
test('notes use existing responses, render safe text, update and clear',async()=>{
 const f=fixture();await f.w.fetch('/api/leads');await wait();
 assert.equal(f.w.document.querySelector('.zulu-deal-note').textContent,'Важлива нотатка');
 assert.equal(f.w.document.querySelector('.zulu-deal-note img'),null);
 f.setData({data:[{id:42,note:'Змінено'}]});await f.w.fetch('/api/leads');await wait();
 assert.equal(f.w.document.querySelectorAll('.zulu-deal-note').length,1);
 assert.equal(f.w.document.querySelector('.zulu-deal-note').textContent,'Змінено');
 f.setData({id:42,note:''});await f.w.fetch('/api/leads');await wait();assert.equal(f.w.document.querySelector('.zulu-deal-note'),null);f.dom.window.close();
});
test('copy preserves full name, prevents opening card, follows reused DOM',async()=>{
 const f=fixture();await wait();let opened=0;const card=f.w.document.querySelector('.lead-card');card.addEventListener('click',()=>opened++);
 f.w.document.querySelector('.zulu-copy-client').click();await wait();assert.equal(f.copied(),'Іван Петренко');assert.equal(opened,0);
 f.w.document.querySelector('.lead-client-name').firstChild.textContent='Марія';f.w.document.querySelector('.zulu-copy-client').click();await wait();assert.equal(f.copied(),'Марія');f.dom.window.close();
});
test('22:00 only for empty client/author deadline; preserves other fields and explicit time',async()=>{
 const f=fixture();const d=f.w.document;
 d.body.insertAdjacentHTML('beforeend','<div data-field-uuid="LD_1021" data-field="Дедлайн клієнта"><a>Добавить</a></div><div class="el-popover" aria-hidden="false"><div name="LD_1021"><div class="el-date-editor"><input role="combobox"></div><div class="el-date-picker__time-header"><span class="el-date-picker__editor-wrap"><input></span><span class="el-date-picker__editor-wrap"><input value="00:00:00"></span></div></div></div>');
 d.querySelector('[data-field-uuid] a').click();await wait();const t=d.querySelector('.el-date-picker__editor-wrap:nth-child(2) input');assert.equal(t.value,'22:00:00');
 t.value='15:30:00';d.body.append(d.createElement('p'));await wait();assert.equal(t.value,'15:30:00');
 const field=d.querySelector('[data-field-uuid]');field.setAttribute('data-field','Дата заявки');field.querySelector('a').click();t.value='00:00:00';d.body.append(d.createElement('p'));await wait();assert.equal(t.value,'00:00:00');f.dom.window.close();
});
test('legacy partial payment calculator is retained',()=>{
 assert.ok(script.includes("{ label: '1/2', value: 1 / 2 }"));assert.ok(script.includes(".payments-popper"));assert.ok(script.includes("getOrderTotal"));
});
