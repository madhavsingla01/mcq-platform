import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Store, ShieldCheck } from 'lucide-react';
import { SellerApplicationFields, SellerApplicationResponse, SellerRegistrationAvailabilityResponse,
  type SellerApplicationData, type SellerField, type SellerFields } from '../../../../../contracts/v1/seller';
import api from '../../api/axios';
import MarketplaceNavigation from '../../components/marketplace/MarketplaceNavigation';
import AccountEmailVerification from '../../components/marketplace/AccountEmailVerification';
import SellerApplicationActions from '../../components/marketplace/SellerApplicationActions';
import SellerAccountStatus from '../../components/marketplace/SellerAccountStatus';
import { WorkspaceSidebarSection } from '../../components/layout/WorkspaceSidebar';
import './SellerRegistrationPage.css';

const steps = ['Seller details', 'Your store', 'Contact and next steps'];
const inputs: { key: SellerField; label: string; type?: string; autoComplete?: string; max: number }[][] = [
  [{ key: 'legalName', label: 'Legal name', autoComplete: 'name', max: 120 },
    { key: 'businessName', label: 'Business name', autoComplete: 'organization', max: 160 }],
  [{ key: 'storeName', label: 'Store name', max: 80 }, { key: 'storeSlug', label: 'Store URL name', max: 60 }],
  [{ key: 'contactEmail', label: 'Contact email', type: 'email', autoComplete: 'email', max: 254 },
    { key: 'supportEmail', label: 'Public support email (optional)', type: 'email', max: 254 },
    { key: 'phone', label: 'Phone with country code (optional)', type: 'tel', autoComplete: 'tel', max: 16 }],
];
function failure(error: unknown) {
  if (error && typeof error === 'object' && 'response' in error && error.response && typeof error.response === 'object' &&
      'data' in error.response && error.response.data && typeof error.response.data === 'object' &&
      'message' in error.response.data && typeof error.response.data.message === 'string') return error.response.data.message;
  return 'Seller registration is unavailable. Please try again.';
}

export default function SellerRegistrationPage() {
  const [application, setApplication] = useState<SellerApplicationData | null>(null);
  const [fields, setFields] = useState<SellerFields>({});
  const [step, setStep] = useState(0), [busy, setBusy] = useState(false), [loading, setLoading] = useState(true);
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [policyNotice, setPolicyNotice] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [registrationAvailable, setRegistrationAvailable] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null), errors = useRef<HTMLDivElement>(null);
  const loadRequest = useRef<AbortController | null>(null);
  const saveRequest = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController(); loadRequest.current = controller;
    setLoading(true); setError(''); setRegistrationAvailable(false);
    void (async () => {
      const [draftResult, policyResult] = await Promise.allSettled([
        api.get<unknown>('/marketplace/seller/application', { signal: controller.signal }),
        api.get<unknown>('/marketplace/seller/registration-availability', { signal: controller.signal }),
      ]);
      if (controller.signal.aborted) return;
      if (draftResult.status === 'fulfilled') {
        const result = SellerApplicationResponse.safeParse(draftResult.value.data);
        if (result.success) { setApplication(result.data.data.application); setFields(result.data.data.application?.fields || {}); }
        else setError('Registration returned an invalid response. Please reload.');
      } else setError(failure(draftResult.reason));
      const availability = policyResult.status === 'fulfilled' ? SellerRegistrationAvailabilityResponse.safeParse(policyResult.value.data) : null;
      if (availability?.success && availability.data.data.available) {
        setRegistrationAvailable(true);
        setPolicyNotice('Save your details now. Email and identity verification and independent approval are required before selling.');
      } else setPolicyNotice(availability?.success
        ? 'Regional registration and verification are being configured. You can prepare a draft; review submission is not available yet.'
        : 'Registration availability could not be checked. Your draft is retained; reload before submitting for review.');
      setLoading(false);
    })();
    return () => { controller.abort(); saveRequest.current?.abort(); };
  }, [attempt]);
  const move = (next: number) => { setStep(next); setNotice(''); requestAnimationFrame(() => heading.current?.focus()); };
  function change<K extends SellerField>(key: K, value: SellerFields[K]) { setFields(current => ({ ...current, [key]: value })); setError(''); setNotice(''); }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy) return;
    const result = SellerApplicationFields.safeParse(Object.fromEntries(Object.entries(fields).filter(([, value]) => value?.trim())));
    if (!result.success) {
      setError(result.error.issues.map(issue => `${issue.path.join('.')}: ${issue.message}`).join('. '));
      requestAnimationFrame(() => errors.current?.focus()); return;
    }
    setBusy(true); setError(''); setNotice('');
    const controller = new AbortController(); saveRequest.current = controller;
    try {
      const response = await api.put<unknown>('/marketplace/seller/application', {
        expectedVersion: application?.version ?? 0, fields: result.data,
      }, { signal: controller.signal });
      if (controller.signal.aborted) return;
      const parsed = SellerApplicationResponse.safeParse(response.data);
      if (!parsed.success || !parsed.data.data.application) throw new Error('Invalid response');
      setApplication(parsed.data.data.application); setFields(parsed.data.data.application.fields);
      setNotice('Registration draft saved. You can return to finish it.');
    } catch (cause: unknown) { if (!controller.signal.aborted) { setError(failure(cause)); requestAnimationFrame(() => errors.current?.focus()); } }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }
  const editable = !application || ['DRAFT', 'ACTION_REQUIRED'].includes(application.state);
  return <div className="seller-registration-page">
    <MarketplaceNavigation />
    <WorkspaceSidebarSection title="Seller registration" order={20}>
      <nav className="seller-registration-steps" aria-label="Registration progress"><ol>{steps.map((label, index) => <li key={label}>
        <button type="button" disabled={loading || busy} aria-current={step === index ? 'step' : undefined} onClick={() => move(index)}>
          <span aria-hidden="true">0{index + 1}</span>{label}
        </button>
      </li>)}</ol></nav>
    </WorkspaceSidebarSection>
    <header className="seller-registration-intro"><Store aria-hidden="true" /><div><h1>Become a seller</h1>
      <p>Build your educational store. Register once, complete verification, and apply for approval.</p></div></header>
    {loading ? <p role="status">Loading your registration…</p> : <>
      <div ref={errors} tabIndex={-1} className="seller-registration-error" role={error ? 'alert' : undefined} hidden={!error}>
        <p>{error}</p><button type="button" onClick={() => setAttempt(value => value + 1)}>Reload saved draft</button>
      </div>
      <div className="seller-registration-grid">
        <form action="/marketplace/seller/register" method="post" aria-labelledby="seller-step-heading" onSubmit={save}>
          <header><p>Step {step + 1} of {steps.length} · {application?.state.replaceAll('_', ' ') || 'NOT STARTED'}</p>
            <h2 id="seller-step-heading" ref={heading} tabIndex={-1}>{steps[step]}</h2>
            <p>Drafts may be incomplete. Saving a draft does not activate selling.</p></header>
          <fieldset disabled={busy || !editable}><legend className="seller-registration-legend">{steps[step]}</legend>
            {step === 0 && <>
              <fieldset className="seller-type-options"><legend>Seller type</legend>
                {(['INDIVIDUAL', 'BUSINESS'] satisfies SellerFields['sellerType'][]).map(type => <label key={type}>
                  <input name="sellerType" type="radio" value={type} checked={fields.sellerType === type} onChange={() => change('sellerType', type)} />
                  <span>{type === 'INDIVIDUAL' ? 'Individual' : 'Business'}</span></label>)}
              </fieldset>
              <label htmlFor="seller-country">Country / region code</label>
              <input id="seller-country" name="country" autoComplete="country" maxLength={2} pattern="[A-Z]{2}" placeholder="For example, IN" value={fields.country || ''}
                aria-describedby="seller-country-help" onChange={event => change('country', event.target.value.toUpperCase())} />
              <small id="seller-country-help">Use your two-letter country code. Requirements vary by country and seller type.</small>
            </>}
            {(inputs[step] || []).filter(input => input.key !== 'businessName' || fields.sellerType === 'BUSINESS').map(input => <div className="seller-registration-field" key={input.key}>
              <label htmlFor={`seller-${input.key}`}>{input.label}</label>
              <input id={`seller-${input.key}`} name={input.key} type={input.type || 'text'} autoComplete={input.autoComplete}
                autoCapitalize={['storeSlug', 'contactEmail', 'supportEmail'].includes(input.key) ? 'none' : undefined}
                spellCheck={input.key === 'storeSlug' ? false : undefined} maxLength={input.max} value={fields[input.key] || ''}
                aria-describedby={input.key === 'storeSlug' ? 'seller-slug-help' : undefined}
                onChange={event => change(input.key, event.target.value)} />
              {input.key === 'storeSlug' && <small id="seller-slug-help">3–60 lowercase letters, numbers and single hyphens. Store URLs are unique.</small>}
            </div>)}
          </fieldset>
          {step === 2 && <aside className="seller-registration-next"><ShieldCheck aria-hidden="true" /><div><h3>Verification protects your store</h3>
            <p>{policyNotice}</p><p>Identity documents and bank details belong in the provider’s secure onboarding, never in these fields.</p></div></aside>}
          {!editable && <p>This application is {application?.state.toLowerCase().replaceAll('_', ' ')}. Its submitted details cannot be edited here.</p>}
          <footer><button type="button" disabled={step === 0 || busy} onClick={() => move(step - 1)}>Previous</button>
            {step < 2 && <button type="button" disabled={busy} onClick={() => move(step + 1)}>Next step</button>}
            <button className="seller-registration-save" type="submit" disabled={busy || !editable}>{busy ? 'Saving…' : 'Save registration draft'}</button></footer>
          <p role="status" aria-live="polite">{notice}</p>
        </form>
        <aside className="seller-registration-summary"><h2>Before you can sell</h2><ol><li>Save your seller details</li><li>Verify email and required identity information</li><li>Accept the seller agreement</li><li>Receive independent approval</li><li>Activate eligible payouts separately</li></ol>
          <p>Your QuizFocus account keeps its existing buyer, quiz and upload access.</p><Link to="/marketplace">Browse resources</Link>
          <AccountEmailVerification />
          <SellerApplicationActions application={application} registrationAvailable={registrationAvailable} dirty={JSON.stringify(fields) !== JSON.stringify(application?.fields || {})}
            onUpdated={updated => { setApplication(updated); setFields(updated.fields); }} /></aside>
        {application?.state === 'APPROVED' && <aside className="seller-registration-summary"><SellerAccountStatus key={application.version} /></aside>}
      </div>
    </>}
  </div>;
}
