// In-memory stand-in for react-native-mmkv, which needs the native module.
export function createMMKV(_: { id: string }) {
  const m = new Map<string, string>()
  return {
    getString: (k: string) => m.get(k),
    set: (k: string, v: string) => void m.set(k, v),
    remove: (k: string) => m.delete(k),
    clearAll: () => m.clear(),
  }
}
