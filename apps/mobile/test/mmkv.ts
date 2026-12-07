// In-memory stand-in for react-native-mmkv, which needs the native module.
export function createMMKV(_: { id: string }) {
  const m = new Map<string, string | boolean>()
  return {
    getString: (k: string) => {
      const v = m.get(k)
      return typeof v === 'string' ? v : undefined
    },
    getBoolean: (k: string) => {
      const v = m.get(k)
      return typeof v === 'boolean' ? v : undefined
    },
    set: (k: string, v: string | boolean) => void m.set(k, v),
    remove: (k: string) => m.delete(k),
    clearAll: () => m.clear(),
  }
}
