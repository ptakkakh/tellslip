// Firebase Cloud Messaging HTTP v1 with a service account. Without the
// FCM_SERVICE_ACCOUNT secret pushes are skipped: devices without Google Play
// get the same events from the app's own polling.
import type { Env } from './env';
import { b64 } from './http';

type ServiceAccount = { client_email: string; private_key: string; project_id: string };

export type Push = { title: string; body: string; data: Record<string, string> };

function der(pem: string): Uint8Array {
  return b64.decode(pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, ''));
}

async function accessToken(env: Env, sa: ServiceAccount): Promise<string> {
  const cached = await env.STATE.get('fcm:token');
  if (cached) return cached;
  const now = Math.floor(Date.now() / 1000);
  const enc = (o: unknown) => b64.url(new TextEncoder().encode(JSON.stringify(o)));
  const unsigned = `${enc({ alg: 'RS256', typ: 'JWT' })}.${enc({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  })}`;
  const key = await crypto.subtle.importKey('pkcs8', der(sa.private_key) as Uint8Array<ArrayBuffer>, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned)));
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${b64.url(sig)}` }),
  });
  if (!res.ok) throw new Error(`FCM auth failed: ${res.status}`);
  const { access_token } = (await res.json()) as { access_token: string };
  await env.STATE.put('fcm:token', access_token, { expirationTtl: 3000 });
  return access_token;
}

/** Sends to each token; returns how many FCM accepted. */
export async function push(env: Env, tokens: string[], msg: Push): Promise<number> {
  if (!env.FCM_SERVICE_ACCOUNT || tokens.length === 0) return 0;
  const sa = JSON.parse(env.FCM_SERVICE_ACCOUNT) as ServiceAccount;
  const auth = await accessToken(env, sa);
  let sent = 0;
  for (const token of tokens) {
    const res = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
      method: 'POST',
      headers: { authorization: `Bearer ${auth}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        message: {
          token,
          notification: { title: msg.title, body: msg.body },
          data: msg.data,
          android: { priority: 'high', notification: { channel_id: msg.data.type === 'sold' ? 'receipts' : 'guards', visibility: 'PUBLIC' } },
        },
      }),
    });
    if (res.ok) sent++;
  }
  return sent;
}
