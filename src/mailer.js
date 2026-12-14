// Envío de correos (solo para recuperar la contraseña). Se activa si existe SMTP_URL.
'use strict';
const url = (process.env.SMTP_URL || '').trim();
let transport = null;
if (url) {
  const nodemailer = require('nodemailer');
  transport = nodemailer.createTransport(url);
}
const FROM = process.env.MAIL_FROM || 'Finzora <no-reply@example.com>';

module.exports = {
  enabled: Boolean(transport),
  sendReset(to, link) {
    return transport.sendMail({
      from: FROM, to,
      subject: 'Restablece tu contraseña de Finzora',
      text: `Has pedido restablecer tu contraseña de Finzora.\n\nAbre este enlace (caduca en 1 hora y solo funciona una vez):\n${link}\n\nSi no lo has pedido tú, ignora este correo: tu contraseña no cambiará.`,
    });
  },
};
