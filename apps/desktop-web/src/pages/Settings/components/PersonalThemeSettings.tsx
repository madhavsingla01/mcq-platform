import { useEffect, useRef, useState, type FormEvent } from 'react';
import { PersonalThemeCss, PERSONAL_THEME_MAX_BYTES } from '../../../../../../contracts/v1/personal-theme';
import { useSettingsStore } from '../../../store/settingsStore';
import { useAuthStore } from '../../../store/authStore';
import FileUploadPopup from '../../../components/upload/FileUploadPopup';
import './PersonalThemeSettings.css';

interface Preferences {
  personalThemeCss?: string; syncStatus: string; syncError: string;
  updatePreference: (key: string, value: string) => void; retryPreferenceSync: () => Promise<void>;
}
export default function PersonalThemeSettings() {
  const saved = useSettingsStore((state: Preferences) => state.personalThemeCss || '');
  const update = useSettingsStore((state: Preferences) => state.updatePreference);
  const syncStatus = useSettingsStore((state: Preferences) => state.syncStatus);
  const syncError = useSettingsStore((state: Preferences) => state.syncError);
  const retrySync = useSettingsStore((state: Preferences) => state.retryPreferenceSync);
  const accountId = useAuthStore((state: { user: { _id?: string; id?: string } | null }) => state.user?._id || state.user?.id || '');
  const [draft, setDraft] = useState(saved), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const readRevision = useRef(0);
  useEffect(() => { setDraft(saved); setError(''); setNotice(''); readRevision.current++; return () => { readRevision.current++; }; }, [saved, accountId]);
  async function upload(file: File) {
    const revision = ++readRevision.current;
    if (!file.name.toLowerCase().endsWith('.css') || file.size > PERSONAL_THEME_MAX_BYTES) { setError('Choose a .css file of 32 KB or smaller.'); return; }
    try {
      const text = await file.text();
      if (revision !== readRevision.current) return;
      const parsed = PersonalThemeCss.safeParse(text);
      if (!parsed.success) { setError(parsed.error.issues[0]?.message || 'Invalid CSS.'); return; }
      setDraft(text); setError(''); setNotice('CSS loaded. Save to apply it to your account.');
    } catch { if (revision === readRevision.current) setError('This file could not be read.'); }
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); readRevision.current++;
    const parsed = PersonalThemeCss.safeParse(draft);
    if (!parsed.success) { setError(parsed.error.issues[0]?.message || 'Invalid CSS.'); return; }
    update('personalThemeCss', parsed.data); setError(''); setNotice('Applied. Account saving follows the preferences status.');
  }
  return <section className="settings-section-card personal-theme-settings" aria-labelledby="personal-css-heading">
    <header className="settings-section-header"><div className="settings-section-header-text"><h3 id="personal-css-heading">Custom Theme</h3></div>
      <FileUploadPopup title="Upload custom theme" description={<span>Choose a CSS file up to 32 KB. See the <a href="/settings/help#theme-css-guide">CSS theme guide</a>.</span>}
        accept=".css,text/css" onFilesSelected={(files: File[]) => { const file = files[0]; if (file) void upload(file); }}>
        {({ open }: { open: () => void }) => <button type="button" className="personal-theme-upload-button" onClick={open}>Upload</button>}
      </FileUploadPopup>
    </header>
    <form className="settings-section-body" onSubmit={save}>
      {draft && <p>{draft === saved ? 'Theme file saved.' : 'Theme file ready to save.'}</p>}
      {error && <p role="alert">{error}</p>}
      {(draft || saved) && <div className="personal-theme-actions"><button type="submit" disabled={draft === saved}>Save CSS</button>
        <button type="button" disabled={draft === saved} onClick={() => { readRevision.current++; setDraft(saved); setError(''); setNotice('Changes discarded.'); }}>Cancel changes</button>
        <button type="button" onClick={() => { readRevision.current++; update('personalThemeCss', ''); setDraft(''); setError(''); setNotice('Personal CSS removed. Your selected theme is restored.'); }}>Remove personal CSS</button>
      </div>}
      {notice && <p role="status" aria-live="polite">{notice}</p>}
      {syncStatus === 'error' && <div role="alert"><p>{syncError || 'Account saving failed. Your changes are kept locally.'}</p><button type="button" onClick={() => retrySync()}>Retry saving preferences</button></div>}
    </form>
  </section>;
}
