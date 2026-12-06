import { createMMKV } from 'react-native-mmkv'

export const storage = createMMKV({ id: 'tellslip' })

/** A random id made on first start; the Worker limits requests per install. */
export function installId(): string {
  let id = storage.getString('install-id')
  if (!id) {
    const b = new Uint8Array(16)
    crypto.getRandomValues(b)
    b[6] = (b[6] & 0x0f) | 0x40
    b[8] = (b[8] & 0x3f) | 0x80
    const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
    id = `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
    storage.set('install-id', id)
  }
  return id
}
