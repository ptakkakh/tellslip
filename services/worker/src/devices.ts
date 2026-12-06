// Which installs belong to which wallet, and their FCM tokens. Kept only to
// deliver the wallet's own receipts and "guard it?" prompts.
import type { Env } from './env';

export type Device = { install: string; fcm: string | null; at: string };

const MAX = 5;

export async function devices(env: Env, wallet: string): Promise<Device[]> {
  return JSON.parse((await env.STATE.get(`devices:${wallet}`)) ?? '[]') as Device[];
}

export async function register(env: Env, wallet: string, install: string, fcm: string | null) {
  const previous = await env.STATE.get(`install:${install}`);
  if (previous && previous !== wallet) await unregister(env, install);
  const list = (await devices(env, wallet)).filter((d) => d.install !== install);
  list.unshift({ install, fcm, at: new Date().toISOString() });
  await env.STATE.put(`devices:${wallet}`, JSON.stringify(list.slice(0, MAX)));
  await env.STATE.put(`install:${install}`, wallet);
  return { devices: Math.min(list.length, MAX) };
}

export async function unregister(env: Env, install: string) {
  const wallet = await env.STATE.get(`install:${install}`);
  if (!wallet) return;
  const list = (await devices(env, wallet)).filter((d) => d.install !== install);
  await env.STATE.put(`devices:${wallet}`, JSON.stringify(list));
  await env.STATE.delete(`install:${install}`);
}

export async function tokensOf(env: Env, wallet: string): Promise<string[]> {
  return (await devices(env, wallet)).map((d) => d.fcm).filter((t): t is string => Boolean(t));
}
