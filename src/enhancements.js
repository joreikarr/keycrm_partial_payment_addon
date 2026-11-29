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
