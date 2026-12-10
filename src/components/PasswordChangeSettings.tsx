import { useRef, useState } from 'react';
import { Eye, EyeOff, KeyRound, LoaderCircle, ShieldCheck, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { MIN_NEW_PASSWORD_LENGTH, validatePasswordChange } from '@/features/auth/passwordPolicy.mjs';

type PasswordChangeSettingsProps = {
  userEmail: string | null;
  userId: string;
};

function describeAuthError(error: { message: string; code?: string }, step: 'verify' | 'update'): string {
  if (error.code === 'over_request_rate_limit' || error.code === 'too_many_requests') {
    return 'Đã có quá nhiều yêu cầu. Vui lòng thử lại sau.';
  }
  if (step === 'verify') {
    if (error.code === 'invalid_credentials' || /invalid login credentials/i.test(error.message)) {
      return 'Mật khẩu hiện tại không đúng.';
    }
    return 'Không thể xác minh mật khẩu hiện tại. Kiểm tra kết nối rồi thử lại.';
  }
  if (error.code === 'same_password') return 'Mật khẩu mới phải khác mật khẩu hiện tại.';
  if (error.code === 'reauthentication_needed') {
    return 'Supabase yêu cầu xác thực lại. Hãy đăng xuất, đăng nhập lại rồi thực hiện đổi mật khẩu.';
  }
  if (error.code === 'weak_password' || /password.*(weak|short|least)/i.test(error.message)) {
    return 'Mật khẩu chưa đáp ứng chính sách bảo mật của tài khoản. Hãy chọn mật khẩu mạnh hơn.';
  }
  return 'Không thể cập nhật mật khẩu. Vui lòng kiểm tra kết nối và thử lại.';
}

export function PasswordChangeSettings({ userEmail, userId }: PasswordChangeSettingsProps) {
  const [editing, setEditing] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [nextPassword, setNextPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const submitting = useRef(false);

  const resetForm = () => {
    setCurrentPassword('');
    setNextPassword('');
    setConfirmation('');
    setShowPassword(false);
    setError(null);
  };

  const cancel = () => {
    if (submitting.current) return;
    resetForm();
    setEditing(false);
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting.current || !userEmail) return;
    setError(null);
    setSuccess(null);
    const validation = validatePasswordChange(currentPassword, nextPassword, confirmation);
    if (validation) {
      setError(validation);
      return;
    }

    submitting.current = true;
    setBusy(true);
    try {
      // The app's installed Supabase JS version does not support
      // updateUser({ current_password }). A fresh password sign-in verifies
      // the current credential on the Supabase server before changing it.
      const { data, error: verifyError } = await supabase.auth.signInWithPassword({
        email: userEmail,
        password: currentPassword,
      });
      if (verifyError) {
        setCurrentPassword('');
        setError(describeAuthError(verifyError, 'verify'));
        return;
      }
      if (data.user?.id !== userId) {
        resetForm();
        setError('Tài khoản đăng nhập đã thay đổi. Vui lòng đăng nhập lại.');
        return;
      }

      const { error: updateError } = await supabase.auth.updateUser({ password: nextPassword });
      if (updateError) {
        setError(describeAuthError(updateError, 'update'));
        return;
      }

      resetForm();
      setEditing(false);
      setSuccess('Đã đổi mật khẩu thành công. Hãy sử dụng mật khẩu mới cho lần đăng nhập tiếp theo.');
    } catch {
      setError('Không thể kết nối đến Supabase Auth. Vui lòng thử lại khi có mạng.');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border px-4 py-3 space-y-3" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}>
      <div className="flex items-start gap-3">
        <KeyRound size={20} aria-hidden="true" className="mt-0.5 shrink-0" style={{ color: 'var(--accent)' }} />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold" style={{ color: 'var(--text)' }}>Đổi mật khẩu</p>
          <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            Xác minh mật khẩu hiện tại trước khi đặt mật khẩu mới. Không thay đổi ghi chú hoặc Habit Tracker.
          </p>
        </div>
      </div>
      {!userEmail ? (
        <p className="text-xs" role="status" style={{ color: 'var(--text-secondary)' }}>
          Tài khoản không có email. Hãy liên hệ quản trị để cập nhật cách đăng nhập.
        </p>
      ) : !editing ? (
        <button type="button" onClick={() => { resetForm(); setSuccess(null); setEditing(true); }}
          className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold hover-bg"
          style={{ borderColor: 'var(--border)', color: 'var(--accent)' }}>
          <KeyRound size={17} aria-hidden="true" /> Đổi mật khẩu
        </button>
      ) : (
        <form onSubmit={event => { void submit(event); }} aria-busy={busy} className="space-y-3">
          <p className="text-xs leading-relaxed" style={{ color: 'var(--text-tertiary)' }}>
            Mật khẩu mới cần ít nhất {MIN_NEW_PASSWORD_LENGTH} ký tự. Nên dùng mật khẩu riêng, không tái sử dụng.
          </p>
          <label className="block space-y-1.5">
            <span className="block text-sm font-medium" style={{ color: 'var(--text)' }}>Mật khẩu hiện tại</span>
            <input type={showPassword ? 'text' : 'password'} autoComplete="current-password"
              value={currentPassword} onChange={event => setCurrentPassword(event.target.value)}
              disabled={busy} required
              className="min-h-11 w-full rounded-lg border px-3 py-2 text-sm outline-none focus-visible:ring-2"
              style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--border)', color: 'var(--text)' }} />
          </label>
          <label className="block space-y-1.5">
            <span className="block text-sm font-medium" style={{ color: 'var(--text)' }}>Mật khẩu mới</span>
            <input type={showPassword ? 'text' : 'password'} autoComplete="new-password"
              value={nextPassword} onChange={event => setNextPassword(event.target.value)}
              disabled={busy} required minLength={MIN_NEW_PASSWORD_LENGTH}
              className="min-h-11 w-full rounded-lg border px-3 py-2 text-sm outline-none focus-visible:ring-2"
              style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--border)', color: 'var(--text)' }} />
          </label>
          <label className="block space-y-1.5">
            <span className="block text-sm font-medium" style={{ color: 'var(--text)' }}>Nhập lại mật khẩu mới</span>
            <input type={showPassword ? 'text' : 'password'} autoComplete="new-password"
              value={confirmation} onChange={event => setConfirmation(event.target.value)}
              disabled={busy} required minLength={MIN_NEW_PASSWORD_LENGTH}
              className="min-h-11 w-full rounded-lg border px-3 py-2 text-sm outline-none focus-visible:ring-2"
              style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--border)', color: 'var(--text)' }} />
          </label>
          <button type="button" aria-pressed={showPassword} disabled={busy}
            onClick={() => setShowPassword(value => !value)}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-xs font-medium"
            style={{ color: 'var(--text-secondary)' }}>
            {showPassword ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
            {showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
          </button>
          {error && <p role="alert" className="text-xs leading-relaxed" style={{ color: 'var(--danger)' }}>{error}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy}
              className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-50"
              style={{ backgroundColor: 'var(--accent)', color: 'white' }}>
              {busy ? <LoaderCircle size={17} className="animate-spin" aria-hidden="true" /> : <ShieldCheck size={17} aria-hidden="true" />}
              {busy ? 'Đang xác minh…' : 'Lưu mật khẩu mới'}
            </button>
            <button type="button" disabled={busy} onClick={cancel}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold disabled:opacity-50"
              style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}>
              <X size={17} aria-hidden="true" /> Hủy
            </button>
          </div>
        </form>
      )}
      {success && <p role="status" className="text-xs leading-relaxed"
        style={{ color: 'var(--success, #558B68)' }}>{success}</p>}
    </div>
  );
}
