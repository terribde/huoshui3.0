import { supabase } from './supabase';

export type JwDestination = 'dashboard' | 'selection';
type EntryResult =
  | { status: 'locked'; points: number; price: number }
  | { status: 'ready'; points: number; ticket: string; action: string };

export class JwLoginRequired extends Error {}

async function tokenFor(userId: string) {
  const session = (await supabase?.auth.getSession())?.data.session;
  if (!session || session.user.id !== userId) throw new JwLoginRequired();
  return session.access_token;
}

export async function requestJwEntry(
  userId: string, target: JwDestination, unlock: boolean, signal: AbortSignal,
): Promise<EntryResult> {
  const token = await tokenFor(userId);
  const response = await fetch('/api/jw/entry', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ target, unlock }),
    signal,
  });
  if (response.status === 401) throw new JwLoginRequired();
  if (!response.ok) throw new Error('教务助手暂不可用，请稍后重试。');
  const { data } = await response.json();
  if (Number.isSafeInteger(data?.points)) {
    if (data.status === 'locked' && Number.isSafeInteger(data.price) && data.price > 0) return data;
    if (data.status === 'ready' && typeof data.action === 'string'
      && typeof data.ticket === 'string' && /^[A-Za-z0-9_-]{43}$/.test(data.ticket)) {
      const action = new URL(data.action);
      if (action.protocol === 'https:' && action.pathname === '/_huoshui/entry'
        && !action.username && !action.password && !action.search && !action.hash) return data;
    }
  }
  throw new Error('无法确认教务助手的访问状态，请稍后重试。');
}

export function enterJwAssistant({ action, ticket }: Extract<EntryResult, { status: 'ready' }>) {
  const form = document.createElement('form');
  form.method = 'POST';
  form.action = action;
  form.hidden = true;
  const input = document.createElement('input');
  input.type = 'hidden';
  input.name = 'ticket';
  input.value = ticket;
  form.append(input);
  document.body.append(form);
  form.submit();
}

export async function closeJwAccess(userId: string) {
  try {
    const token = await tokenFor(userId);
    await fetch('/api/jw/logout', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(1500),
    });
  } catch {
    // The main sign-out can proceed if the gateway is unavailable.
  }
}
