import 'server-only';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { request } from 'node:https';
import { SITE_URL } from '@/constants/site';

const settingsUrl = `https://firestore.googleapis.com/v1/projects/${process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID}/databases/(default)/documents/settings/telegram`;

// The site reads settings anonymously. Keep the destination confidential and
// prevent a direct Firestore edit from redirecting alerts to an arbitrary chat.
function key() {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error('Bot unavailable');
  return createHash('sha256').update('telegram-destination:').update(token).digest();
}

export async function saveChatIds(chatIds: string[], idToken: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(chatIds)), cipher.final()]);
  const value = Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64');
  const res = await fetch(settingsUrl, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: { destination: { stringValue: value } } }),
    signal: AbortSignal.timeout(7000),
  });
  if (!res.ok) throw new Error('Settings write failed');
}

export async function getChatIds(): Promise<string[]> {
  const res = await fetch(settingsUrl, { cache: 'no-store', signal: AbortSignal.timeout(7000) });
  if (res.status === 404) return [];
  if (!res.ok) throw new Error('Settings read failed');
  const value = Buffer.from((await res.json()).fields.destination.stringValue, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key(), value.subarray(0, 12));
  decipher.setAuthTag(value.subarray(12, 28));
  const plaintext = Buffer.concat([decipher.update(value.subarray(28)), decipher.final()]).toString();
  // Older settings contain a single numeric ID or an empty string.
  if (!plaintext.startsWith('[')) return plaintext ? [plaintext] : [];
  return JSON.parse(plaintext);
}

// Keep the token-bearing URL out of Next's fetch logs.
function sendAlert(chatId: string, text: string) {
  return new Promise<void>((resolve, reject) => {
    const req = request({
      hostname: 'api.telegram.org',
      path: `/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(7000),
    }, res => {
      res.resume();
      if (res.statusCode === 200) resolve();
      else reject(new Error('Telegram delivery failed'));
    });
    req.on('error', reject);
    req.end(JSON.stringify({ chat_id: chatId, text, link_preview_options: { is_disabled: true } }));
  });
}

export async function sendAlerts(chatIds: string[], text: string) {
  const results = await Promise.allSettled(chatIds.map(id => sendAlert(id, text)));
  return chatIds.filter((_, index) => results[index].status === 'rejected');
}

export async function notifyEnquiry() {
  if (!process.env.TELEGRAM_BOT_TOKEN) return;
  try {
    const chatIds = await getChatIds();
    const failed = await sendAlerts(chatIds, `New enquiry on Zaref\nOpen Messages: ${SITE_URL}/admin/messages`);
    if (failed.length) console.error('Telegram delivery failures:', failed.length);
  } catch {
    console.error('Enquiry saved, but Telegram notification failed.');
  }
}
