/** Accept the two reminder link formats emitted by Tanooki; never execute untrusted paths. */
export function getPushReminderIntent(search) {
  const params = new URLSearchParams(search);
  const raw = params.get('habit') ||
    (params.get('habitReminder') === '1' ? params.get('habitId') : null);
  return raw && /^[0-9a-f-]{36}$/i.test(raw) ? { habitId: raw } : null;
}
