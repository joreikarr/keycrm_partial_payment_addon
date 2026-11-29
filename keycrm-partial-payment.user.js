// ==UserScript==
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

(function () {
  'use strict';
  const notes = new Map();
  const deadlineNames = new Set(['Дедлайн клієнта', 'Дедлайн автора']);
  let queued = false;
  let deadline = null;
  const visible = el => el && el.getClientRects().length && el.closest('[aria-hidden="true"]') === null;
  function schedule() {
    if (queued || !document.body) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; render(); });
  }
  function remember(data, depth = 0) {
    if (!data || typeof data !== 'object' || depth > 9) return;
    const noteKey = Object.prototype.hasOwnProperty.call(data, 'manager_comment') ? 'manager_comment' : 'note';
    if (!Array.isArray(data) && Number.isInteger(Number(data.id)) && Number(data.id) > 0 &&
        Object.prototype.hasOwnProperty.call(data, noteKey) && (data[noteKey] === null || typeof data[noteKey] === 'string')) {
      notes.set(String(data.id), data[noteKey] || '');
    }
    for (const value of Object.values(data)) if (value && typeof value === 'object') remember(value, depth + 1);
    schedule();
  }
  function isLeadResponse(url) {
    try {
      const u = new URL(url, location.href);
      const tenant = location.hostname.split('.')[0];
      return [location.hostname, `${tenant}.api.keycrm.app`].includes(u.hostname) && /(?:lead|pipeline)/i.test(u.pathname);
    } catch { return false; }
  }
  // Observe responses already requested by CRM. No API keys, extra requests or external storage.
  const originalFetch = window.fetch;
  if (originalFetch) window.fetch = function (...args) {
    const result = originalFetch.apply(this, args);
    result.then(response => {
      if (response.ok && isLeadResponse(response.url || args[0]?.url || args[0])) {
        response.clone().json().then(remember).catch(() => {});
      }
    }).catch(() => {});
    return result;
  };
  const originalOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.addEventListener('load', () => {
      if (this.status < 200 || this.status >= 300 || !isLeadResponse(this.responseURL || url)) return;
      try { remember(this.responseType === 'json' ? this.response : JSON.parse(this.responseText)); } catch {}
    }, { once: true });
    return originalOpen.call(this, method, url, ...rest);
  };
  function plainText(html) {
    const doc = new DOMParser().parseFromString(String(html), 'text/html');
    doc.querySelectorAll('script,style,iframe,object').forEach(el => el.remove());
    doc.querySelectorAll('br').forEach(el => el.replaceWith('\n'));
    doc.querySelectorAll('p,div,li').forEach(el => el.append('\n'));
    return (doc.body.textContent || '').trim();
  }
  async function copyName(button, nameNode) {
    const name = Array.from(nameNode.childNodes).filter(n => n !== button).map(n => n.textContent).join('').trim();
    try {
      await navigator.clipboard.writeText(name);
      button.textContent = '✓'; button.title = 'Ім’я скопійовано';
    } catch {
      button.textContent = '!'; button.title = 'Браузер заборонив копіювання. Виділіть ім’я вручну.';
    }
    setTimeout(() => { if (button.isConnected) { button.textContent = '⧉'; button.title = 'Копіювати ім’я клієнта'; } }, 1800);
  }
  function render() {
    document.querySelectorAll('.lead-card[data-id]').forEach(card => {
      const name = card.querySelector('.lead-client-name');
      if (name && !name.querySelector('.zulu-copy-client')) {
        const button = document.createElement('button');
        button.type = 'button'; button.className = 'zulu-copy-client'; button.textContent = '⧉';
        button.title = 'Копіювати ім’я клієнта'; button.setAttribute('aria-label', button.title);
        for (const event of ['pointerdown','mousedown','dblclick']) button.addEventListener(event, e => e.stopPropagation());
        button.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); copyName(button, name); });
        name.append(button);
      }
      const id = card.getAttribute('data-id');
      let note = card.querySelector('.zulu-deal-note');
      if (!notes.has(id)) return;
      const text = plainText(notes.get(id));
      if (!text) { note?.remove(); return; }
      if (!note) {
        note = document.createElement('div'); note.className = 'zulu-deal-note';
        (card.querySelector('.lead-content') || card).append(note);
      }
      if (note.textContent !== text) note.textContent = text;
      if (note.title !== text) note.title = text;
    });
    applyDeadline();
  }
  function setInput(input, value) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function deadlinePopover() {
    if (!deadline) return null;
    return Array.from(document.querySelectorAll('.el-popover')).find(p =>
      visible(p) && p.querySelector(`[name="${CSS.escape(deadline.uuid)}"]`));
  }
  function applyDeadline() {
    if (!deadline || !deadline.empty || deadline.manual) return;
    const popover = deadlinePopover();
    if (!popover) return;
    const time = popover.querySelector('.el-date-picker__time-header .el-date-picker__editor-wrap:nth-child(2) input');
    if (time && visible(time) && (!time.value || /^00:00(?::00)?$/.test(time.value))) setInput(time, '22:00:00');
    const input = popover.querySelector('.el-date-editor input[role="combobox"]');
    if (input && /\d{4}[-/]\d{2}[-/]\d{2}[ T]00:00(?::00)?$/.test(input.value)) {
      setInput(input, input.value.replace(/00:00(?::00)?$/, '22:00'));
    }
  }
  document.addEventListener('click', event => {
    const field = event.target.closest('[data-field-uuid][data-field]');
    if (field) {
      if (!deadlineNames.has(field.getAttribute('data-field'))) { deadline = null; return; }
      const value = field.querySelector('a')?.textContent.trim() || '';
      deadline = { uuid: field.getAttribute('data-field-uuid'), empty: /^(?:\+?\s*)?(?:Добавить|Додати|\(пусто\))$/.test(value), manual: false };
    }
    if (deadline && (event.target.closest('.el-date-table') || field)) setTimeout(applyDeadline, 0);
  }, true);
  document.addEventListener('input', event => {
    if (!deadline || !event.isTrusted) return;
    const p = deadlinePopover();
    if (p?.contains(event.target) && event.target.closest('.el-date-picker__editor-wrap:nth-child(2)')) deadline.manual = true;
  }, true);
  function start() {
    const style = document.createElement('style');
    style.textContent = `.zulu-copy-client{margin-left:6px;padding:0 4px;background:transparent;color:inherit;border:0;cursor:pointer;font:inherit}.zulu-copy-client:focus-visible{outline:2px solid #4398ff}.zulu-deal-note{margin-top:8px;padding:6px 8px;border-left:2px solid #8597af;background:rgba(128,128,128,.1);white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px;line-height:1.4;max-height:10em;overflow:auto;cursor:text;user-select:text}`;
    document.head.append(style);
    new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-hidden','data-id'] });
    schedule();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true }); else start();
})();

function startPartialPayment(){ const GM_addStyle = css => { const style = document.createElement('style'); style.textContent=css; document.head.append(style); };
(function () {
  'use strict';

  GM_addStyle(`
    .kcrm-partial-payment-row {
      display: flex;
      gap: 8px;
      align-items: stretch;
      width: 100%;
    }

    .kcrm-partial-payment-row .kcrm-fraction-wrap {
      flex: 0 0 42%;
      min-width: 0;
    }

    .kcrm-partial-payment-row .kcrm-amount-wrap {
      flex: 1 1 58%;
      min-width: 0;
    }

    .kcrm-partial-payment-label {
      display: block;
      font-size: 12px;
      line-height: 1.4;
      margin-bottom: 4px;
      color: var(--text-color, #606266);
    }

    .kcrm-partial-payment-item {
      margin-bottom: 12px;
    }

    .kcrm-partial-payment-item .el-form-item__content {
      margin-left: 0 !important;
    }
  `);

  const FRACTIONS = [
    { label: '1/2', value: 1 / 2 },
    { label: '1/3', value: 1 / 3 },
    { label: '1/4', value: 1 / 4 },
    { label: '1/5', value: 1 / 5 },
    { label: '1/10', value: 1 / 10 },
  ];

  const INJECTED_ATTR = 'data-kcrm-partial-payment';
  let activeOrderRoot = null;

  function findOrderRootFromTarget(target) {
    if (!target || !(target instanceof Element)) return null;

    return (
      target.closest('.view-order') ||
      target.closest('.key-datatable-detail-row')?.querySelector('.view-order') ||
      null
    );
  }

  document.addEventListener(
    'click',
    (e) => {
      const btn = e.target.closest('button, .el-popover__reference');

      if (!btn?.textContent?.includes('Добавить оплату')) return;
      if (!btn.closest('.payments-part, .order-prices, .view-order')) return;

      const root = findOrderRootFromTarget(btn);

      if (root) activeOrderRoot = root;
    },
    true
  );

  function parsePriceText(text) {
    if (!text) return 0;

    const cleaned = text
      .replace(/\u00a0/g, ' ')
      .replace(/грн\.?/gi, '')
      .replace(/\s/g, '')
      .replace(',', '.')
      .replace(/[^\d.-]/g, '');

    const n = parseFloat(cleaned);

    return Number.isFinite(n) ? n : 0;
  }

  function getOrderTotal(orderRoot) {
    if (!orderRoot) return 0;

    const sumPart = orderRoot.querySelector('.sum-part');

    if (sumPart) {
      for (const item of sumPart.querySelectorAll('.price-item')) {
        const label = item.querySelector('.price-label');

        if (label?.textContent?.includes('Сумма за товары')) {
          const val = item.querySelector('.price-value.md');

          if (val) return parsePriceText(val.textContent);
        }
      }

      const first = sumPart.querySelector('.price-value.md');

      if (first) return parsePriceText(first.textContent);
    }

    const fallback = orderRoot.querySelector('.price-value.md');

    return fallback ? parsePriceText(fallback.textContent) : 0;
  }

  function formatUah(amount) {
    const fixed = Math.round(amount * 100) / 100;
    const [intPart, dec] = fixed.toFixed(2).split('.');
    const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

    return `${grouped},${dec} грн.`;
  }

  function createFormItem(labelText, contentEl) {
    const item = document.createElement('div');

    item.className =
      'el-form-item el-form-item--small kcrm-partial-payment-item';

    const content = document.createElement('div');

    content.className = 'el-form-item__content';
    content.style.marginLeft = '0px';

    if (labelText) {
      const label = document.createElement('label');

      label.className = 'kcrm-partial-payment-label';
      label.textContent = labelText;

      content.appendChild(label);
    }

    content.appendChild(contentEl);
    item.appendChild(content);

    return item;
  }

  function buildFractionSelect(onChange) {
    const outer = document.createElement('div');

    outer.className = 'el-select full-width el-select--small';

    const inputWrap = document.createElement('div');

    inputWrap.className = 'el-input el-input--small el-input--suffix';

    const select = document.createElement('select');

    select.className = 'el-input__inner';

    FRACTIONS.forEach((f, i) => {
      const opt = document.createElement('option');

      opt.value = String(f.value);
      opt.textContent = f.label;

      if (i === 0) opt.selected = true;

      select.appendChild(opt);
    });

    select.addEventListener('change', () => {
      onChange(parseFloat(select.value));
    });

    inputWrap.appendChild(select);
    outer.appendChild(inputWrap);

    return { outer, select };
  }

  function buildReadonlyAmount() {
    const wrap = document.createElement('div');

    wrap.className =
      'full-width el-input el-input--small is-disabled el-input-group el-input-group--append';

    const input = document.createElement('input');

    input.type = 'text';
    input.readOnly = true;
    input.tabIndex = -1;
    input.className = 'el-input__inner';

    const append = document.createElement('div');

    append.className = 'el-input-group__append';
    append.textContent = 'UAH';

    wrap.appendChild(input);
    wrap.appendChild(append);

    return { wrap, input };
  }

  function findNearestOrderRoot(popover) {
    const details = [...document.querySelectorAll('.view-order')].filter(
      (el) => {
        const row = el.closest('.key-datatable-detail-row');

        if (!row) return false;

        const rect = row.getBoundingClientRect();

        return rect.height > 0 && rect.width > 0;
      }
    );

    if (details.length === 1) return details[0];

    const popRect = popover.getBoundingClientRect();

    let best = null;
    let bestDist = Infinity;

    for (const el of details) {
      const r = el.getBoundingClientRect();

      const dist =
        Math.abs(r.top - popRect.bottom) +
        Math.abs(r.left - popRect.left);

      if (dist < bestDist) {
        bestDist = dist;
        best = el;
      }
    }

    return best;
  }

  function injectIntoPopover(popover) {
    if (popover.getAttribute(INJECTED_ATTR) === '1') return;

    const form = popover.querySelector('form.el-form');

    if (!form) return;

    const orderRoot = activeOrderRoot || findNearestOrderRoot(popover);

    let total = getOrderTotal(orderRoot);

    const row = document.createElement('div');

    row.className = 'kcrm-partial-payment-row';

    const { outer: fractionOuter, select } = buildFractionSelect(
      (fraction) => {
        readonlyInput.value = formatUah(total * fraction);
      }
    );

    const { wrap: amountWrap, input: readonlyInput } =
      buildReadonlyAmount();

    row.appendChild(fractionOuter);
    row.appendChild(amountWrap);

    const block = createFormItem('Часткова оплата', row);

    const amountField = form
      .querySelector('input[name="amount"]')
      ?.closest('.el-form-item');

    if (amountField) {
      form.insertBefore(block, amountField);
    } else {
      form.appendChild(block);
    }

    readonlyInput.value = formatUah(total * parseFloat(select.value));

    popover.setAttribute(INJECTED_ATTR, '1');
  }

  function scanPopovers() {
    document.querySelectorAll('.payments-popper').forEach((popover) => {
      const hidden = popover.getAttribute('aria-hidden') === 'true';

      if (!hidden) injectIntoPopover(popover);
    });
  }

  const bodyObserver = new MutationObserver(scanPopovers);

  bodyObserver.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
  });

  scanPopovers();
})();

}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',startPartialPayment,{once:true});else startPartialPayment();