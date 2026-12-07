/** Only web push links issued by the Tanooki Service Worker are special routes. */
export function getPushReminderIntent(search) {
  const params = new URLSearchParams(search);
  if (params.get('habitReminder') !== '1') return null;
  const rawId = params.get('habitId');
  // Habit IDs are opaque text identifiers. Reject unexpectedly large or invalid values.
  const habitId = rawId && rawId.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(rawId) ? rawId : null;
  return { habitId };
}
