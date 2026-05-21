import nodemailer from 'nodemailer';
import type SMTPTransport from 'nodemailer/lib/smtp-transport/index.js';
import { config } from '../config.js';

interface SendMailInput {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

const smtpConfigured = Boolean(config.smtp.host);

const transporter = smtpConfigured
  ? nodemailer.createTransport({
      host: config.smtp.host,
      port: config.smtp.port,
      secure: config.smtp.secure,
      auth: config.smtp.user
        ? {
            user: config.smtp.user,
            pass: config.smtp.pass,
          }
        : undefined,
    } satisfies SMTPTransport.Options)
  : null;

function htmlEscape(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export async function sendMail(input: SendMailInput): Promise<void> {
  if (!transporter) {
    if (config.isProduction) {
      throw new Error('SMTP 邮件服务未配置。');
    }
    console.log('[email:dev]', input);
    return;
  }

  await transporter.sendMail({
    from: config.smtp.from,
    to: input.to,
    subject: input.subject,
    text: input.text,
    html: input.html,
  });
}

export async function sendVerificationEmail(email: string, token: string): Promise<void> {
  const verifyUrl = `${config.appBaseUrl.replace(/\/$/, '')}/auth/verify-email?token=${encodeURIComponent(token)}`;
  await sendMail({
    to: email,
    subject: '验证你的 GLaDOS Checkin 邮箱',
    text: `请打开以下链接完成邮箱验证：\n\n${verifyUrl}\n\n如果不是你发起的注册，可以忽略这封邮件。`,
    html: `<p>请打开以下链接完成邮箱验证：</p><p><a href="${htmlEscape(verifyUrl)}">${htmlEscape(verifyUrl)}</a></p><p>如果不是你发起的注册，可以忽略这封邮件。</p>`,
  });
}

export async function sendRegistrationCodeEmail(email: string, code: string): Promise<void> {
  await sendMail({
    to: email,
    subject: '你的 GLaDOS Checkin 注册验证码',
    text: `你的注册验证码是：${code}\n\n验证码 10 分钟内有效。如果不是你发起的注册，可以忽略这封邮件。`,
    html: `<p>你的注册验证码是：</p><p style="font-size:24px;font-weight:700;letter-spacing:4px">${htmlEscape(code)}</p><p>验证码 10 分钟内有效。如果不是你发起的注册，可以忽略这封邮件。</p>`,
  });
}

export async function sendPasswordResetCodeEmail(email: string, code: string): Promise<void> {
  await sendMail({
    to: email,
    subject: '你的 GLaDOS Checkin 找回密码验证码',
    text: `你的找回密码验证码是：${code}\n\n验证码 10 分钟内有效。如果不是你发起的找回密码，可以忽略这封邮件。`,
    html: `<p>你的找回密码验证码是：</p><p style="font-size:24px;font-weight:700;letter-spacing:4px">${htmlEscape(code)}</p><p>验证码 10 分钟内有效。如果不是你发起的找回密码，可以忽略这封邮件。</p>`,
  });
}

export async function sendFailureEmail(input: {
  to: string;
  accountName: string;
  message: string;
}): Promise<void> {
  await sendMail({
    to: input.to,
    subject: `GLaDOS 签到失败：${input.accountName}`,
    text: `账号：${input.accountName}\n结果：签到失败\n原因：${input.message}`,
    html: `<p><strong>账号：</strong>${htmlEscape(input.accountName)}</p><p><strong>结果：</strong>签到失败</p><p><strong>原因：</strong>${htmlEscape(input.message)}</p>`,
  });
}

export async function sendDailySummaryEmail(input: {
  to: string;
  summaryDay: string;
  successCount: number;
  failureCount: number;
  rows: Array<{
    accountName: string;
    status: string;
    message: string;
    leftDays: number | null;
  }>;
}): Promise<void> {
  const lines = input.rows.map((row) => {
    const leftDays = row.leftDays === null ? '-' : row.leftDays.toFixed(2);
    return `${row.accountName}: ${row.status} / ${leftDays} days / ${row.message}`;
  });

  const htmlRows = input.rows
    .map((row) => {
      const leftDays = row.leftDays === null ? '-' : row.leftDays.toFixed(2);
      return `<tr><td>${htmlEscape(row.accountName)}</td><td>${htmlEscape(row.status)}</td><td>${htmlEscape(leftDays)}</td><td>${htmlEscape(row.message)}</td></tr>`;
    })
    .join('');

  await sendMail({
    to: input.to,
    subject: `GLaDOS 每日签到摘要 ${input.summaryDay}`,
    text: [
      `日期：${input.summaryDay}`,
      `成功：${input.successCount}`,
      `失败：${input.failureCount}`,
      '',
      ...lines,
    ].join('\n'),
    html: `<p>日期：${htmlEscape(input.summaryDay)}</p><p>成功：${input.successCount}，失败：${input.failureCount}</p><table border="1" cellpadding="6" cellspacing="0"><thead><tr><th>账号</th><th>状态</th><th>剩余天数</th><th>消息</th></tr></thead><tbody>${htmlRows}</tbody></table>`,
  });
}
