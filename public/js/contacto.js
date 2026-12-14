// Contacto: no envía nada a ningún servidor. Solo abre un borrador en la app de correo del usuario.
// La dirección se toma del enlace #contact-email para cambiarla en un solo sitio (contacto.html).
(function () {
  'use strict';
  document.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('contact-form');
    const link = document.getElementById('contact-email');
    const status = document.getElementById('contact-status');
    if (!form || !link) return;
    const to = link.getAttribute('href').replace(/^mailto:/, '');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const subject = document.getElementById('m-subject').value;
      const body = document.getElementById('m-body').value.trim();
      if (!body) {
        status.className = 'msg warn'; status.textContent = 'Escribe un mensaje antes de continuar.'; status.hidden = false;
        return;
      }
      const url = `mailto:${to}?subject=${encodeURIComponent('[Pasta Clara] ' + subject)}&body=${encodeURIComponent(body)}`;
      status.className = 'msg info';
      status.textContent = 'Abriendo tu aplicación de correo… Si no se abre, escribe directamente a ' + to + '.';
      status.hidden = false;
      window.location.href = url;
    });
  });
})();
