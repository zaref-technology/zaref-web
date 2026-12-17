import { after } from 'next/server';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { notifyEnquiry } from '@/lib/telegram';
import type { MessageInput } from '@/types/message';

function parseEnquiry(body: unknown): MessageInput | null {
  if (!body || typeof body !== 'object') return null;
  const fields = body as Record<string, unknown>;
  const read = (key: keyof MessageInput) =>
    typeof fields[key] === 'string' ? fields[key].trim() : '';
  const name = read('name');
  const email = read('email');
  const phone = read('phone');
  const message = read('message');
  if (!name || !message || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  if (phone && !/^\d{7,15}$/.test(phone.replace(/\D/g, ''))) return null;
  return {
    name, email, phone, message,
    company: read('company'),
    projectType: read('projectType'),
    budget: read('budget'),
  };
}

export async function POST(request: Request) {
  if (!request.headers.get('content-type')?.startsWith('application/json')) {
    return new Response(null, { status: 415 });
  }
  const raw = await request.text();
  if (raw.length > 32000) return new Response(null, { status: 413 });

  let data;
  try {
    data = parseEnquiry(JSON.parse(raw));
  } catch {
    return new Response(null, { status: 400 });
  }
  if (!data) return new Response(null, { status: 400 });

  const subject = [data.projectType || 'General Inquiry', data.company].filter(Boolean).join(' — ');
  try {
    await addDoc(collection(db, 'messages'), {
      ...data, subject, read: false, createdAt: serverTimestamp(),
    });
  } catch {
    return new Response(null, { status: 503 });
  }
  after(notifyEnquiry);
  return new Response(null, { status: 201 });
}
