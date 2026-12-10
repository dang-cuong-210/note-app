import React from 'react';
import { createRoot } from 'react-dom/client';
import App from '../../src/App';
import '../../src/index.css';
import { controls, rpcCalls, supabase } from './noteSyncRecovery.mock.mjs';
import { loadGuestSnapshot, mutateGuestSnapshot } from '../../src/lib/guestStorage';

let authListener;
const session = () => controls.account
  ? { user: { id: controls.account, email: 'qa@example.com' }, access_token: 'test-only-token' }
  : null;
Object.assign(supabase.auth, {
  onAuthStateChange(callback) {
    authListener = callback;
    queueMicrotask(() => callback('INITIAL_SESSION', session()));
    return { data: { subscription: { unsubscribe() {} } } };
  },
  async signInWithPassword({ email }) {
    if (email !== 'qa@example.com') return { error: { message: 'Invalid login credentials' } };
    controls.account = 'account-a';
    authListener('SIGNED_IN', session());
    return { error: null };
  },
  async signUp() { return { error: null }; },
  async signOut() {
    controls.account = null;
    authListener('SIGNED_OUT', null);
    return { error: null };
  },
});
controls.notes = [{
  id: 'cloud-note', user_id: 'account-a', title: 'Cloud note', content: '<p>Cloud only</p>',
  folder_id: null, pinned: false, archived: false, trashed: false, trashed_at: null,
  created_at: 1, updated_at: 1, revision: 1,
}];
window.guestTest = { loadGuestSnapshot, mutateGuestSnapshot, rpcCalls };
createRoot(document.getElementById('root')).render(React.createElement(App));
