import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { MIN_NEW_PASSWORD_LENGTH, validatePasswordChange } from '../src/features/auth/passwordPolicy.mjs';

test('password change requires the current password and 12-character new password', () => {
  assert.equal(MIN_NEW_PASSWORD_LENGTH, 12);
  assert.equal(validatePasswordChange('', 'NewPassword123!', 'NewPassword123!'), 'Nhập mật khẩu hiện tại.');
  assert.equal(validatePasswordChange('OldPassword123!', '', ''), 'Nhập mật khẩu mới.');
  assert.equal(validatePasswordChange('OldPassword123!', 'short1', 'short1'), 'Mật khẩu mới phải có ít nhất 12 ký tự.');
});

test('new password must differ from current and match confirmation', () => {
  const current = 'currentSecret!123';
  assert.equal(validatePasswordChange(current, current, current), 'Mật khẩu mới phải khác mật khẩu hiện tại.');
  assert.equal(validatePasswordChange(current, 'DifferentPassword!123', 'DifferentPassword!124'), 'Mật khẩu xác nhận không trùng khớp.');
  assert.equal(validatePasswordChange(current, 'DifferentPassword!123', 'DifferentPassword!123'), null);
  assert.equal(validatePasswordChange(current, 'a'.repeat(12), 'a'.repeat(12)), null);
});

test('password form is account-only, masked, cancellable and shows Supabase results', async () => {
  const [settings, app, form] = await Promise.all([
    readFile(new URL('../src/components/SettingsView.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/App.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/components/PasswordChangeSettings.tsx', import.meta.url), 'utf8'),
  ]);
  assert.match(app, /userId=\{user\?\.id \?\? null\}/);
  assert.match(settings, /!onGuestSignIn && userId && <PasswordChangeSettings userEmail=\{userEmail\} userId=\{userId\} \/>/);
  assert.match(form, /autoComplete="current-password"/);
  assert.equal((form.match(/autoComplete="new-password"/g) ?? []).length, 2);
  assert.match(form, /type=\{showPassword \? 'text' : 'password'\}/);
  assert.match(form, /setCurrentPassword\(''\)/);
  assert.match(form, /setNextPassword\(''\)/);
  assert.match(form, /setConfirmation\(''\)/);
  assert.match(form, /setEditing\(false\)/);
  assert.match(form, /aria-pressed=\{showPassword\}/);
  assert.match(form, /role="alert"/);
  assert.match(form, /role="status"/);
  assert.match(form, /const submitting = useRef\(false\)/);
});

test('client verifies existing password with server before updating and never logs secrets', async () => {
  const form = await readFile(new URL('../src/components/PasswordChangeSettings.tsx', import.meta.url), 'utf8');
  const verifiedAt = form.indexOf('await supabase.auth.signInWithPassword');
  const changedAt = form.indexOf('await supabase.auth.updateUser');
  assert.ok(verifiedAt > 0 && changedAt > verifiedAt, 'verify before writing new password');
  assert.match(form, /password: currentPassword/);
  assert.match(form, /data\.user\?\.id !== userId/);
  assert.match(form, /updateUser\(\{ password: nextPassword \}\)/);
  assert.match(form, /if \(submitting\.current\)/);
  assert.match(form, /const validation = validatePasswordChange\(/);
  assert.doesNotMatch(form, /console\.(log|info|warn|error)|localStorage|sessionStorage|JSON\.stringify/);
  assert.doesNotMatch(form, /service_role|supabase\.from\(/);
});

test('form never exposes change-password control to unsigned-in guest', async () => {
  const settings = await readFile(new URL('../src/components/SettingsView.tsx', import.meta.url), 'utf8');
  assert.match(settings, /onGuestSignIn \? \(/);
  assert.match(settings, /!onGuestSignIn && userId && <PasswordChangeSettings/);
});
