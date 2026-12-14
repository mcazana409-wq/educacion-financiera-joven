// Formularios de acceso: crear cuenta, entrar, recuperar y restablecer la contraseña.
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);

  function pwToggles() {
    document.querySelectorAll('.pw-toggle').forEach((b) => b.addEventListener('click', () => {
      const input = b.parentElement.querySelector('input');
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      b.textContent = show ? 'Ocultar' : 'Mostrar';
      b.setAttribute('aria-pressed', String(show));
    }));
  }

  function bind(formId, handler) {
    const form = $(formId);
    if (!form) return;
    const btn = form.querySelector('button[type="submit"]');
    const msg = form.querySelector('.form-msg');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      FA.showMsg(msg, '');
      FA.setLoading(btn, true);
      try { await handler(form, msg); }
      catch (err) { FA.showMsg(msg, err.message, 'err'); }
      finally { FA.setLoading(btn, false); }
    });
  }

  document.addEventListener('DOMContentLoaded', async () => {
    pwToggles();

    // Si ya hay sesión, entrar o registrarse lleva directamente al panel.
    if ($('login-form') || $('register-form')) {
      try { await FA.api('/api/me'); location.replace(FA.nextUrl()); return; } catch (e) { /* sin sesión */ }
    }

    bind('register-form', async (f) => {
      if (f.password.value !== f.password2.value) throw new Error('Las contraseñas no coinciden.');
      await FA.api('/api/auth/register', { method: 'POST', body: { email: f.email.value, password: f.password.value, accept: f.accept.checked } });
      location.href = 'panel.html?bienvenida=1';
    });

    bind('login-form', async (f) => {
      await FA.api('/api/auth/login', { method: 'POST', body: { email: f.email.value, password: f.password.value } });
      location.href = FA.nextUrl();
    });

    bind('forgot-form', async (f, msg) => {
      const r = await FA.api('/api/auth/forgot', { method: 'POST', body: { email: f.email.value } });
      FA.showMsg(msg, r.message, 'ok');
      f.reset();
    });

    const tokenMatch = location.hash.match(/token=([A-Za-z0-9_-]{20,100})/);
    if ($('reset-form') && !tokenMatch) FA.showMsg($('reset-form').querySelector('.form-msg'), 'Este enlace no es válido. Pide uno nuevo desde «He olvidado mi contraseña».', 'err');
    bind('reset-form', async (f, msg) => {
      if (!tokenMatch) throw new Error('Este enlace no es válido. Pide uno nuevo.');
      if (f.password.value !== f.password2.value) throw new Error('Las contraseñas no coinciden.');
      await FA.api('/api/auth/reset', { method: 'POST', body: { token: tokenMatch[1], password: f.password.value } });
      history.replaceState(null, '', location.pathname);
      FA.showMsg(msg, 'Contraseña cambiada. Ya puedes iniciar sesión.', 'ok');
      f.reset();
      setTimeout(() => { location.href = 'entrar.html'; }, 1500);
    });
  });
})();
