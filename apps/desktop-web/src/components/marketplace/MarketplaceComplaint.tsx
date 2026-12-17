import { useId, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import { MarketplaceCaseResponse } from '../../../../../contracts/v1/marketplace.js';
import api from '../../api/axios';
import SmallPopup from '../ui/SmallPopup';
import './MarketplaceCases.css';

export default function MarketplaceComplaint({ listingId, title }: { listingId: string; title: string }) {
  const [open, setOpen] = useState(false), [category, setCategory] = useState('copyright'), [reason, setReason] = useState(''), [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [invalid, setInvalid] = useState(false), [notice, setNotice] = useState('');
  const id = useId(), field = useRef<HTMLTextAreaElement | null>(null);
  const submit = async () => {
    if (!reason.trim()) { setError('Explain the issue before submitting.'); setInvalid(true); field.current?.focus(); return; }
    setBusy(true); setError('');
    try {
      const result = await api.post<unknown>('/admin/marketplace/reports', { listingId, category, reason: reason.trim(), description: details.trim() });
      MarketplaceCaseResponse.parse(result.data); setOpen(false); setReason(''); setDetails(''); setNotice('Report saved for moderation review. Submitting a report does not remove the listing automatically.');
    } catch (cause: unknown) { setError(isAxiosError(cause) && typeof cause.response?.data?.message === 'string' ? cause.response.data.message : 'The report could not be saved. Try again.'); }
    finally { setBusy(false); }
  };
  return <section className="marketplace-case-panel" aria-label="Report this listing">
    <button type="button" onClick={() => { setOpen(true); setError(''); setInvalid(false); }}>Report listing</button>
    {notice && <p role="status">{notice}</p>}
    <SmallPopup isOpen={open} title="Report listing" description={title} busy={busy} onClose={() => setOpen(false)} className="marketplace-case-dialog"
      actions={<><button type="button" ref={element => { element?.setAttribute('autofocus', ''); }} disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
        <button type="button" disabled={busy} onClick={() => void submit()}>Submit report</button></>}>
      <p>Your account identity is kept private from the creator. Your claim and supporting details may be shared with them during review. Avoid passwords, private contact details and unrelated personal information.</p>
      <fieldset disabled={busy}><legend>Report category</legend>{[['copyright', 'Copyright'], ['inappropriate', 'Inappropriate content'], ['spam', 'Spam'], ['other', 'Other']].map(([value, label]) => <label key={value}>
        <input type="radio" name={id + '-category'} value={value} checked={category === value} onChange={() => setCategory(value || 'other')} /> {label}</label>)}</fieldset>
      <label htmlFor={id + '-reason'}>Reason (required)</label><p id={id + '-hint'}>Describe the issue, up to 500 characters. A moderator reviews the claim.</p>
      <textarea id={id + '-reason'} ref={field} name="reason" required maxLength={500} value={reason} disabled={busy} aria-invalid={invalid}
        aria-describedby={id + '-hint' + (invalid ? ' ' + id + '-error' : '')} onChange={event => { setReason(event.target.value); setInvalid(false); setError(''); }} />
      <label htmlFor={id + '-details'}>Supporting details (optional)</label><p>For a copyright claim, identify the original work and explain which material is affected. Up to 2000 characters.</p>
      <textarea id={id + '-details'} name="description" maxLength={2000} value={details} disabled={busy} onChange={event => setDetails(event.target.value)} />
      {error && <p role="alert" id={id + '-error'}>{error}</p>}
    </SmallPopup>
  </section>;
}
