import fs from 'node:fs';
const legacy = fs.readFileSync(new URL('./src/partial-payment.js', import.meta.url), 'utf8').replace(/^[\s\S]*?\/\/ ==\/UserScript==\s*/, '');
const enhancements = fs.readFileSync(new URL('./src/enhancements.js', import.meta.url), 'utf8');
const header = `// ==UserScript==
// @name         KeyCRM — частичная оплата
// @name:ru      ZULU — помощник CRM
// @name:uk      ZULU — помічник CRM
// @name:en      ZULU — CRM assistant
// @namespace    company.internal
// @version      2.0.1
// @description  Часткова оплата, нотатки угод, копіювання імені та дедлайни о 22:00.
// @match        https://*.keycrm.app/*
// @grant        none
// @run-at       document-start
// @noframes
// @updateURL    https://raw.githubusercontent.com/joreikarr/keycrm_partial_payment_addon/main/keycrm-partial-payment.user.js
// @downloadURL  https://raw.githubusercontent.com/joreikarr/keycrm_partial_payment_addon/main/keycrm-partial-payment.user.js
// ==/UserScript==
`;
const wrapper = `function startPartialPayment(){ const GM_addStyle = css => { const style = document.createElement('style'); style.textContent=css; document.head.append(style); };\n${legacy}\n}\nif(document.readyState==='loading')document.addEventListener('DOMContentLoaded',startPartialPayment,{once:true});else startPartialPayment();`;
fs.writeFileSync(new URL('./keycrm-partial-payment.user.js',import.meta.url), header+'\n'+enhancements+'\n'+wrapper);
