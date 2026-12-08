import dotenv from 'dotenv';
import nodemailer from 'nodemailer';
dotenv.config();

export function correoOtpConfigurado() {
  return Boolean(String(process.env.SMTP_USER || '').trim() &&
    String(process.env.SMTP_APP_PASSWORD || '').replace(/\s/g, ''));
}

export async function enviarCodigoOtp(destinatario, codigo, minutos = 10) {
  if (!correoOtpConfigurado()) throw new Error('SMTP_NOT_CONFIGURED');
  const usuario = String(process.env.SMTP_USER).trim();
  const puerto = Number(process.env.SMTP_PORT || 587);
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: puerto,
    secure: puerto === 465,
    auth: { user: usuario, pass: String(process.env.SMTP_APP_PASSWORD).replace(/\s/g, '') },
    connectionTimeout: 12000,
    greetingTimeout: 12000,
    socketTimeout: 18000
  });
  await transport.sendMail({
    from: { name: 'OGESS Bajo Mayo · Supervisión PP0018', address: String(process.env.SMTP_FROM || usuario).trim() },
    to: destinatario,
    subject: 'Código de acceso · OGESS Bajo Mayo',
    text: 'Tu código de acceso OGESS es: ' + codigo + '. Vence en ' + minutos +
      ' minutos. Si no lo solicitaste, ignora este correo.',
    html: '<div style="margin:0;background:#f3f6f8;padding:28px 12px;font-family:Arial,sans-serif;color:#172033">' +
      '<div style="max-width:420px;margin:0 auto;overflow:hidden;border:1px solid #e1e7ec;border-radius:14px;background:#fff">' +
      '<div style="height:4px;background:#287b73"></div>' +
      '<div style="padding:24px 26px 22px">' +
      '<div style="font-size:12px;font-weight:700;letter-spacing:1px;color:#287b73">OGESS BAJO MAYO</div>' +
      '<h1 style="margin:18px 0 6px;font-size:20px;line-height:1.3">Tu código de acceso</h1>' +
      '<div style="padding:16px 0 10px;font-size:34px;font-weight:700;letter-spacing:8px;color:#172033">' + codigo + '</div>' +
      '<p style="margin:0;font-size:14px;color:#64748b">Vence en ' + minutos + ' minutos.</p>' +
      '<p style="margin:22px 0 0;padding-top:14px;border-top:1px solid #edf0f2;font-size:12px;color:#7b8794">Si no lo solicitaste, ignora este correo.</p>' +
      '</div></div></div>'
  });
}

function escaparHtml(value) {
  return String(value || '').replace(/[&<>"']/g, (caracter) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[caracter]);
}

export async function enviarEnlaceCredencial({ destinatario, nombre, usuario, url, proposito }) {
  if (!correoOtpConfigurado()) throw new Error('SMTP_NOT_CONFIGURED');
  const remitente = String(process.env.SMTP_USER).trim();
  const puerto = Number(process.env.SMTP_PORT || 587);
  const esActivacion = proposito === 'ACTIVACION';
  const accion = esActivacion ? 'Activa tu cuenta y crea tu contraseña' : 'Restablece tu contraseña';
  const transporte = nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: puerto,
    secure: puerto === 465,
    auth: { user: remitente, pass: String(process.env.SMTP_APP_PASSWORD).replace(/\s/g, '') },
    connectionTimeout: 12000,
    greetingTimeout: 12000,
    socketTimeout: 18000
  });
  const nombreSeguro = escaparHtml(nombre || '');
  const usuarioSeguro = escaparHtml(usuario || '');
  const urlSegura = escaparHtml(url);
  const asunto = esActivacion ? 'Activa tu cuenta · OGESS Bajo Mayo' : 'Restablece tu contraseña · OGESS Bajo Mayo';
  const texto = `${nombre || 'Hola'},\n\nTu usuario para OGESS es: ${usuario}\n\n${accion}: ${url}\n\nEl enlace vence en ${esActivacion ? '24 horas' : '30 minutos'} y solo puede utilizarse una vez. Si no solicitaste este mensaje, ignóralo.`;
  await transporte.sendMail({
    from: { name: 'OGESS Bajo Mayo · Supervisión PP0018', address: String(process.env.SMTP_FROM || remitente).trim() },
    to: destinatario,
    subject: asunto,
    text: texto,
    html: '<div style="margin:0;background:#f3f6f8;padding:28px 12px;font-family:Arial,sans-serif;color:#172033">' +
      '<div style="max-width:480px;margin:0 auto;overflow:hidden;border:1px solid #e1e7ec;border-radius:14px;background:#fff">' +
      '<div style="height:4px;background:#287b73"></div><div style="padding:24px 26px">' +
      '<div style="font-size:12px;font-weight:700;letter-spacing:1px;color:#287b73">OGESS BAJO MAYO</div>' +
      `<h1 style="margin:18px 0 10px;font-size:20px;line-height:1.3">${accion}</h1>` +
      `<p style="font-size:14px;color:#475569">Hola ${nombreSeguro}. Tu usuario es <strong>${usuarioSeguro}</strong>.</p>` +
      `<p style="margin:24px 0"><a href="${urlSegura}" style="display:inline-block;padding:13px 20px;border-radius:9px;background:#087f72;color:#fff;text-decoration:none;font-weight:700">${esActivacion ? 'Crear contraseña' : 'Restablecer contraseña'}</a></p>` +
      `<p style="font-size:13px;color:#64748b">El enlace vence en ${esActivacion ? '24 horas' : '30 minutos'} y solo puede utilizarse una vez.</p>` +
      '<p style="margin:22px 0 0;padding-top:14px;border-top:1px solid #edf0f2;font-size:12px;color:#7b8794">Si no solicitaste este mensaje, ignóralo.</p>' +
      '</div></div></div>'
  });
}
