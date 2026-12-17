'use client';

import { useEffect, useState } from 'react';
import { Plus, Send, Trash2 } from 'lucide-react';
import { useAuth } from '@/app/context/AuthContext';
import { MAX_TELEGRAM_CHATS } from '@/constants/telegram';
import type { User } from 'firebase/auth';

type Result = { chatIds: string[]; failed?: string[] };

async function telegram(user: User, method: 'GET' | 'PUT' | 'POST', body?: object): Promise<Result> {
  const response = await fetch('/api/telegram', {
    method,
    headers: {
      Authorization: `Bearer ${await user.getIdToken()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data?.error || 'Could not load Telegram settings.');
  // A previous deployment may still return a single chatId.
  const chatIds = data?.chatIds ?? (typeof data?.chatId === 'string' ? [data.chatId].filter(Boolean) : null);
  if (!Array.isArray(chatIds) || !chatIds.every(id => typeof id === 'string')) {
    throw new Error('Unexpected Telegram settings response. Please reload the page.');
  }
  return { chatIds, failed: data.failed };
}

export default function TelegramPage() {
  const { user } = useAuth();
  const [savedIds, setSaved] = useState<string[] | null>(null);
  const [draft, setInput] = useState('');
  // Fast Refresh can retain the previous single-chat form's state.
  const saved = Array.isArray(savedIds) ? savedIds : null;
  const input = typeof draft === 'string' ? draft : '';
  const pendingIds = input.split(/[\s,]+/).filter(Boolean);
  const [busy, setBusy] = useState('load');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!user) return;
    let active = true;
    telegram(user, 'GET').then(({ chatIds }) => {
      if (active) setSaved(chatIds);
    }).catch(err => {
      if (active) setError(err.message);
    }).finally(() => {
      if (active) setBusy('');
    });
    return () => { active = false; };
  }, [user]);

  async function update(action: 'add' | 'test' | 'remove', chatId?: string) {
    if (!user || busy || !saved) return;
    setError('');
    setNotice('');
    setBusy(action);
    try {
      if (action === 'test') {
        const { chatIds, failed = [] } = await telegram(user, 'POST', { chatId });
        setSaved(chatIds);
        if (failed.length) {
          setError(`Delivery failed for ${failed.join(', ')}. Check the IDs and bot permissions.`);
        } else {
          setNotice(chatId ? `Test sent to ${chatId}.` : `Test sent to all ${chatIds.length} chats.`);
        }
        return;
      }
      const next = action === 'add'
        ? [...new Set([...saved, ...pendingIds])]
        : saved.filter(id => id !== chatId);
      if (action === 'add' && next.length === saved.length) {
        setError('Enter at least one new chat ID.');
        return;
      }
      const { chatIds } = await telegram(user, 'PUT', { chatIds: next });
      setSaved(chatIds);
      if (action === 'add') setInput('');
      setNotice(chatIds.length ? 'Saved chats updated.' : 'All chats removed. Alerts are off.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="max-w-2xl">
      <h1 className="text-2xl font-extrabold sm:text-3xl">Telegram alerts</h1>
      <p className="mt-2 mb-6 text-muted">Every saved chat gets a link to Messages when a new enquiry arrives.</p>
      <div className="card grid gap-5">
        <p className="text-sm leading-6">
          Open <a className="font-semibold text-primary underline" href="https://t.me/zareftechnologybot" target="_blank" rel="noreferrer">@zareftechnologybot</a> and tap Start.
          For a group, add the bot and allow it to send messages.
        </p>
        <form className="grid gap-3" onSubmit={e => { e.preventDefault(); update('add'); }}>
          <label className="grid gap-2 font-semibold">
            Telegram chat IDs
            <textarea required rows={2} autoComplete="off"
              className="rounded-xl border border-border bg-background px-4 py-3 font-normal"
              placeholder={busy === 'load' ? 'Loading…' : '123456789, -1001234567890'}
              value={input} disabled={!!busy || !saved}
              onChange={e => { setInput(e.target.value); setError(''); setNotice(''); }} />
            <span className="text-sm font-normal text-muted">Separate IDs with commas or new lines. Up to {MAX_TELEGRAM_CHATS} chats.</span>
          </label>
          <button className="btn-primary sm:justify-self-start disabled:opacity-50" disabled={!!busy || !saved || !pendingIds.length}>
            <Plus size={17} /> {busy === 'add' ? 'Saving…' : 'Add chats'}
          </button>
        </form>
        {error && <p role="alert" className="text-danger">{error}</p>}
        {notice && <p role="status">{notice}</p>}
        {saved && <section className="border-t border-border pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Saved chats ({saved.length})</h2>
            {saved.length > 1 && <button className="min-h-11 font-semibold text-primary" disabled={!!busy}
              onClick={() => update('test')}>Test all</button>}
          </div>
          {!saved.length && <p className="mt-2 text-sm text-muted">Alerts are off. Add a chat to enable them.</p>}
          <ul className="divide-y divide-border">
            {saved.map(id => <li key={id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <code>{id}</code>
              <div className="flex gap-4">
                <button className="flex min-h-11 items-center gap-2 text-primary" disabled={!!busy}
                  aria-label={`Test chat ${id}`} onClick={() => update('test', id)}><Send size={16} /> Test</button>
                <button className="flex min-h-11 items-center gap-2 text-danger" disabled={!!busy}
                  aria-label={`Remove chat ${id}`} onClick={() => update('remove', id)}><Trash2 size={16} /> Remove</button>
              </div>
            </li>)}
          </ul>
        </section>}
      </div>
    </div>
  );
}
