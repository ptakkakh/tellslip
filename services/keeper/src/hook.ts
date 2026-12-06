// Guard events to the Worker, which pushes them to the owner's devices.
import { createHmac } from 'node:crypto';

export type KeeperEvent = {
  type: 'tripped' | 'sold' | 'failed';
  owner: string;
  mint: string;
  amount?: string;
  proceeds?: string;
  quote?: string;
  signature?: string;
  at: string;
};

export async function report(url: string | undefined, secret: string | undefined, e: KeeperEvent): Promise<void> {
  if (!url || !secret) return;
  const body = JSON.stringify(e);
  const sig = createHmac('sha256', secret).update(body).digest('hex');
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-tellslip-signature': sig }, body });
  if (!res.ok) throw new Error(`Worker hook ${res.status}`);
}
