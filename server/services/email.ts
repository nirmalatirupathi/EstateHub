import nodemailer from 'nodemailer'
import { config } from '../config.js'

export function isEmailConfigured(): boolean {
  const { host, user, pass, from } = config.smtp
  return Boolean(host && user && pass && from)
}

export async function sendPasswordResetEmail(email: string, resetUrl: string): Promise<void> {
  const { host, port, secure, user, pass, from } = config.smtp
  if (!isEmailConfigured() || !host || !user || !pass || !from) {
    throw new Error('Email delivery is not configured. Set SMTP_HOST, SMTP_USER, SMTP_PASS and SMTP_FROM.')
  }
  const transporter = nodemailer.createTransport({ host, port, secure, auth: { user, pass } })
  await transporter.sendMail({
    from,
    to: email,
    subject: 'Reset your EstateHub password',
    text: `We received a request to reset your EstateHub password. Use this link within 30 minutes:\n\n${resetUrl}\n\nIf you did not request a reset, you can ignore this email.`,
    html: `<p>We received a request to reset your EstateHub password.</p><p><a href="${resetUrl}">Choose a new password</a></p><p>This link expires in 30 minutes. If you did not request a reset, you can ignore this email.</p>`,
  })
}
