// chrome.storage.session with a chrome.storage.local fallback
// (Firefox and older Chrome lack storage.session).
const impl = chrome.storage.session ?? chrome.storage.local;

export const sessionStore = {
  get: (key: string) => impl.get(key),
  set: (items: Record<string, unknown>) => impl.set(items),
  remove: (key: string) => impl.remove(key),
  onChanged: impl.onChanged,
};
