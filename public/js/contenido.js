// Contenido educativo publicado desde la administración (artículos, recursos y preguntas frecuentes).
// Se pinta como texto: nunca se interpreta HTML que venga del servidor.
(function () {
  'use strict';
  const LABEL = { articulo: 'Artículos', recurso: 'Más recursos', faq: 'Preguntas frecuentes' };
  function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function block(type, items) {
    const wrap = el('div', 'cms-block');
    wrap.append(el('h2', 'cms-title', LABEL[type]));
    items.forEach((it) => {
      if (type === 'faq') {
        const d = el('details', 'card cms-faq'); d.append(el('summary', null, it.title));
        it.body.split(/\n{2,}/).forEach((p) => d.append(el('p', null, p)));
        wrap.append(d); return;
      }
      const c = el('article', 'card cms-item');
      c.append(el('h3', null, it.title));
      if (it.summary) c.append(el('p', 'cms-summary', it.summary));
      if (it.body) it.body.split(/\n{2,}/).slice(0, type === 'articulo' ? 50 : 3).forEach((p) => c.append(el('p', null, p)));
      if (it.url && /^https:\/\//.test(it.url)) {
        const a = el('a', 'cms-link', 'Abrir enlace ↗'); a.href = it.url; a.target = '_blank'; a.rel = 'noopener noreferrer nofollow'; c.append(a);
      }
      c.append(el('p', 'cms-date', 'Actualizado: ' + it.updated));
      wrap.append(c);
    });
    return wrap;
  }
  document.addEventListener('DOMContentLoaded', async () => {
    const section = document.getElementById('cms');
    const box = section && section.querySelector('.cms-wrap');
    if (!box || !window.fetch) return;
    for (const type of ['articulo', 'recurso', 'faq']) {
      try {
        const r = await fetch('/api/content?type=' + type, { credentials: 'omit' });
        if (!r.ok) continue;
        const d = await r.json();
        if (d.items && d.items.length) box.append(block(type, d.items));
      } catch (e) { /* sin contenido extra: la página sigue funcionando */ }
    }
    section.hidden = !box.children.length;
  });
})();
