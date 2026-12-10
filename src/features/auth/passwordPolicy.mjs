export const MIN_NEW_PASSWORD_LENGTH = 12;

/**
 * Validate locally before any Auth call. No password is logged, saved, or sent
 * to the Tanooki data tables. Server-side Supabase password policies still apply.
 */
export function validatePasswordChange(currentPassword, nextPassword, confirmation) {
  if (!currentPassword) return 'Nhập mật khẩu hiện tại.';
  if (!nextPassword) return 'Nhập mật khẩu mới.';
  if (nextPassword.length < MIN_NEW_PASSWORD_LENGTH) {
    return 'Mật khẩu mới phải có ít nhất 12 ký tự.';
  }
  if (nextPassword === currentPassword) {
    return 'Mật khẩu mới phải khác mật khẩu hiện tại.';
  }
  if (nextPassword !== confirmation) {
    return 'Mật khẩu xác nhận không trùng khớp.';
  }
  return null;
}
