import assert from 'node:assert/strict';
import { before, after, afterEach, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { initTestDOM, closeTestDOM, loadComponent, React, render, fireEvent, cleanup, act, screen } from './theme-test-helper.mjs';

const { AccountSettings } = await loadComponent('src/pages/Settings/components/AccountSettings.jsx');
const { PrivacySettings } = await loadComponent('src/pages/Settings/components/PrivacySettings.jsx');
const store = await loadComponent('src/store/settingsStore.js');
before(() => initTestDOM());
afterEach(() => { cleanup(); store.setServerSessionAuthenticated(false); localStorage.clear(); delete globalThis.__testAuth; delete globalThis.__testAxios; });
after(() => closeTestDOM());

function account(id, fields = {}) {
  return { _id: id, name: id, bio: '', gender: 'prefer_not_to_say', socialLinks: [], ...fields };
}
async function debounce() { await act(async () => { await delay(780); }); }

test('failed profile autosave keeps the draft and offers a working retry without repeated requests', async () => {
  const writes = [];
  let fail = true;
  globalThis.__testAuth = {
    user: account('profile-owner'),
    updateProfile: async payload => {
      writes.push(payload);
      if (fail) throw new Error('Connection interrupted');
      globalThis.__testAuth.user = { ...globalThis.__testAuth.user, ...payload };
    },
  };
  const view = render(React.createElement(AccountSettings));
  fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'My retained draft' } });
  await debounce();
  assert.equal(writes.length, 1);
  assert.equal(screen.getByLabelText('Display name').value, 'My retained draft');
  assert.ok(screen.getByText('Connection interrupted').closest('[role="status"]'));
  await debounce();
  assert.equal(writes.length, 1, 'failed saves must not retry indefinitely');
  fail = false;
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Retry saving profile' })); });
  view.rerender(React.createElement(AccountSettings));
  assert.equal(writes.length, 2);
  assert.equal(globalThis.__testAuth.user.name, 'My retained draft');
  assert.equal(screen.queryByRole('button', { name: 'Retry saving profile' }), null);
});

test('switching accounts clears profile drafts, social links and passwords while an old save is pending', async () => {
  let finish;
  const writes = [];
  globalThis.__testAuth = {
    user: account('first-owner', { socialLinks: [{ platform: 'Website', url: 'https://example.com' }] }),
    updateProfile: payload => { writes.push(payload); return new Promise(resolve => { finish = resolve; }); },
  };
  const view = render(React.createElement(AccountSettings));
  fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'First unsaved name' } });
  fireEvent.change(screen.getByPlaceholderText('Enter current password first'), { target: { value: 'private-password' } });
  await debounce();
  assert.equal(writes.length, 1);
  globalThis.__testAuth = { user: account('second-owner'), updateProfile: async payload => { writes.push(payload); } };
  view.rerender(React.createElement(AccountSettings));
  assert.equal(screen.getByLabelText('Display name').value, 'second-owner');
  assert.equal(screen.getByPlaceholderText('Enter current password first').value, '');
  assert.ok(screen.getByText(/No links added yet/));
  await act(async () => { finish(); });
  await debounce();
  assert.equal(writes.length, 1, 'the new account must not autosave the old account draft');
  assert.equal(screen.queryByText('Profile changes saved automatically.'), null);
});

test('a late profile response cannot be applied after signing out and back into the same account', async () => {
  let finish;
  globalThis.__testAxios = { patch: () => new Promise(resolve => { finish = resolve; }) };
  store.setServerSessionAuthenticated(true, 'returning-owner');
  const pending = store.queueProfileUpdate({ bio: 'old session draft' });
  await delay(0);
  store.setServerSessionAuthenticated(false);
  store.setServerSessionAuthenticated(true, 'returning-owner');
  const rejected = assert.rejects(pending, /session changed/i);
  finish({ data: { data: { user: { _id: 'returning-owner', bio: 'old session draft' } } } });
  await rejected;
});

const red = { _id: '100000000000000000000001', username: 'red_member', name: 'Red Member' };
const blue = { _id: '100000000000000000000002', username: 'blue_member', name: 'Blue Member' };
const blockedPage = (users, pages = 1) => ({ data: { data: { users, pagination: { pages } } } });

test('privacy settings retry the blocked list and unblock by ID with predictable focus and pagination', async () => {
  globalThis.__testAuth = { user: account('block-owner'), getSessions: async () => [] };
  const requested = [];
  let unblockCount = 0;
  globalThis.__testAxios = {
    get: async (url, { params }) => {
      assert.equal(url, '/social/blocks');
      requested.push(params.page);
      if (requested.length === 1) throw new Error('Unavailable');
      if (params.page === 2) return unblockCount > 1 ? blockedPage([]) : blockedPage([blue], 2);
      return blockedPage([red], unblockCount > 1 ? 1 : 2);
    },
    delete: async (url, { signal }) => {
      assert.equal(url, `/social/users/${blue._id}/block`);
      assert.equal(signal.aborted, false);
      if (++unblockCount === 1) throw new Error('Unavailable');
      return { data: { success: true } };
    },
  };

  await act(async () => { render(React.createElement(PrivacySettings)); });
  assert.ok(screen.getByText('Could not load blocked accounts.'));
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Retry' })); });
  assert.ok(screen.getByText('Red Member'));
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Next' })); });
  assert.ok(screen.getByText('Page 2 of 2'));
  const unblock = screen.getByRole('button', { name: 'Unblock @blue_member' });
  await act(async () => { fireEvent.click(unblock); });
  assert.ok(screen.getByText('Could not unblock @blue_member. Try again.'));
  assert.ok(screen.getByText('Blue Member'));
  unblock.focus();
  await act(async () => { fireEvent.click(unblock); });
  assert.ok(screen.getByText('Unblocked @blue_member.'));
  assert.equal(document.activeElement, screen.getByText('Unblocked @blue_member.'));
  assert.equal(screen.queryByText('Blue Member'), null);
  assert.ok(screen.getByText('Red Member'));
  assert.deepEqual(requested, [1, 1, 2, 2, 1]);
});

test('switching accounts cancels the old blocked-list request and discards its response', async () => {
  let resolveFirst;
  let cancelledSignal;
  let count = 0;
  globalThis.__testAuth = { user: account('first-block-owner'), getSessions: async () => [] };
  globalThis.__testAxios = {
    get: async (_url, { signal }) => {
      if (++count === 1) {
        cancelledSignal = signal;
        return new Promise(resolve => { resolveFirst = resolve; });
      }
      return blockedPage([blue]);
    },
  };
  const view = render(React.createElement(PrivacySettings));
  await act(async () => {
    globalThis.__testAuth.user = account('second-block-owner');
    view.rerender(React.createElement(PrivacySettings));
  });
  assert.ok(cancelledSignal.aborted);
  await act(async () => { resolveFirst(blockedPage([red])); });
  assert.ok(screen.getByText('Blue Member'));
  assert.equal(screen.queryByText('Red Member'), null);
});
