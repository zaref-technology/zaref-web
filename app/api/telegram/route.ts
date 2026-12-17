import { MAX_TELEGRAM_CHATS } from '@/constants/telegram';
import { adminToken } from '@/lib/admin-auth';
import { getChatIds, saveChatIds, sendAlerts } from '@/lib/telegram';

function error(message: string, status: number) {
  return Response.json({ error: message }, { status });
}

async function handle(request: Request) {
  const token = await adminToken(request);
  if (!token) return error('Sign in again to manage alerts.', 401);
  if (!process.env.TELEGRAM_BOT_TOKEN) return error('Set TELEGRAM_BOT_TOKEN on the server.', 503);

  if (request.method === 'PUT') {
    const body = await request.json().catch(() => null);
    const ids: unknown = body?.chatIds;
    if (!Array.isArray(ids) || ids.length > MAX_TELEGRAM_CHATS ||
        !ids.every(id => typeof id === 'string' && /^-?[1-9]\d{0,15}$/.test(id))) {
      return error(`Enter up to ${MAX_TELEGRAM_CHATS} numeric chat IDs. Keep the minus sign for groups.`, 400);
    }
    const chatIds = [...new Set<string>(ids)];
    try {
      await saveChatIds(chatIds, token);
      return Response.json({ chatIds });
    } catch {
      return error('Could not save. Check your Firestore settings permissions.', 503);
    }
  }

  let chatIds;
  try {
    chatIds = await getChatIds();
  } catch {
    return error('Could not read the saved chats. Check the bot token and Firestore permissions.', 503);
  }
  if (request.method === 'POST') {
    const body = await request.json().catch(() => null);
    if (!chatIds.length || !body || (body.chatId !== undefined && !chatIds.includes(body.chatId))) {
      return error('Choose a saved chat first.', 400);
    }
    const targets = body.chatId ? [body.chatId] : chatIds;
    const failed = await sendAlerts(targets, 'Zaref test message — enquiry alerts are connected.');
    return Response.json({ chatIds, failed });
  }
  // Older open admin tabs expect a string and call trim() on it.
  return Response.json({ chatIds, chatId: chatIds[0] ?? '' }, {
    headers: { 'Cache-Control': 'private, no-store' },
  });
}

export { handle as GET, handle as PUT, handle as POST };
