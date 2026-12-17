import { useEffect, useId, useState } from 'react';

const kindOf = (value: unknown) => value === undefined ? 'unset' : value === null ? 'empty' :
  Array.isArray(value) ? 'list' : typeof value === 'object' ? 'fields' : typeof value;
const kinds = ['unset', 'string', 'number', 'boolean', 'empty', 'list', 'fields'];
const names = ['Not specified', 'Text', 'Number', 'Yes / no', 'Empty value', 'List of values', 'Named values'];
function initial(kind: string): unknown {
  switch (kind) { case 'string': return ''; case 'number': return 0; case 'boolean': return false;
    case 'list': return []; case 'fields': return {}; case 'empty': return null; default: return undefined; }
}
function NumericAnswer({ value, onChange, touched, id }: { value: number; id: string; onChange: (value: unknown) => void; touched: () => void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  return <input id={id} name={id} type="text" inputMode="decimal" required value={text} onChange={event => {
    const text = event.currentTarget.value; setText(text); touched();
    const number = Number(text), valid = text.trim() !== '' && Number.isFinite(number);
    event.currentTarget.setCustomValidity(valid ? '' : 'Enter a finite number.');
    if (valid) onChange(number);
  }} />;
}

/** All existing bounded JSON answer shapes can be edited without exposing a JSON/code editor. */
export default function ExpectedAnswerEditor({ value, onChange, touched, label = 'Expected answer', depth = 0 }: {
  value: unknown; onChange: (value: unknown) => void; touched: () => void; label?: string; depth?: number;
}) {
  const id = useId(), [newKey, setNewKey] = useState(''), [keyError, setKeyError] = useState(''), [shown, setShown] = useState(20);
  const kind = kindOf(value);
  const entries: [string, unknown][] = typeof value === 'object' && value !== null && !Array.isArray(value) ? Object.entries(value) : [];
  return <fieldset className="bank-answer-fields"><legend>{label}</legend>
    <label htmlFor={id + '-kind'}>Response format</label>
    <select id={id + '-kind'} name={id + '-kind'} value={kind} onChange={event => {
      if (kinds.includes(event.currentTarget.value)) { onChange(initial(event.currentTarget.value)); setShown(20); }
    }}>
      {kinds.map((kind, index) => <option key={kind} value={kind} disabled={depth >= 11 && (kind === 'list' || kind === 'fields')}>{names[index]}</option>)}
    </select>
    {typeof value === 'string' && <><label htmlFor={id + '-text'}>{label} text</label>
      <textarea id={id + '-text'} name={id + '-text'} value={value} maxLength={32768} rows={3} onChange={event => onChange(event.currentTarget.value)} /></>}
    {typeof value === 'number' && <><label htmlFor={id + '-number'}>{label} number</label>
      <NumericAnswer id={id + '-number'} value={value} onChange={onChange} touched={touched} /></>}
    {typeof value === 'boolean' && <label className="bank-check"><input type="checkbox" checked={value} onChange={event => onChange(event.currentTarget.checked)} />Yes / true</label>}
    {Array.isArray(value) && <>
      {value.slice(0, shown).map((child: unknown, index) => <div key={index} className="bank-answer-child">
        <ExpectedAnswerEditor value={child} label={`${label}, item ${index + 1}`} depth={depth + 1} touched={touched}
          onChange={next => onChange(value.map((item: unknown, current: number) => current === index ? next ?? null : item))} />
        <button type="button" onClick={() => onChange(value.filter((_: unknown, current: number) => current !== index))}>Remove item {index + 1}</button>
      </div>)}
      {shown < value.length && <button type="button" onClick={() => setShown(count => count + 20)}>Show more answer items</button>}
      <button type="button" disabled={value.length >= 500} onClick={() => onChange([...value, ''])}>Add answer item</button>
    </>}
    {kind === 'fields' && <>
      {entries.slice(0, shown).map(([key, child]) => <div key={key} className="bank-answer-child">
        <ExpectedAnswerEditor value={child} label={`${label}, ${key}`} depth={depth + 1} touched={touched}
          onChange={next => onChange(Object.fromEntries(entries.map(([field, original]) => [field, field === key ? next ?? null : original])))} />
        <button type="button" onClick={() => onChange(Object.fromEntries(entries.filter(([field]) => field !== key)))}>Remove field {key}</button>
      </div>)}
      {shown < entries.length && <button type="button" onClick={() => setShown(count => count + 20)}>Show more answer fields</button>}
      <label htmlFor={id + '-field'}>New answer field name</label>
      <input id={id + '-field'} name={id + '-field'} value={newKey} maxLength={120} onChange={event => { setNewKey(event.currentTarget.value); setKeyError(''); }} />
      {keyError && <p role="alert">{keyError}</p>}
      <button type="button" disabled={entries.length >= 500} onClick={() => {
        const key = newKey.trim();
        if (!key || ['__proto__', 'constructor', 'prototype'].includes(key) || entries.some(([field]) => field === key)) {
          setKeyError('Choose a unique field name.'); return;
        }
        onChange(Object.fromEntries([...entries, [key, '']])); setNewKey('');
      }}>Add answer field</button>
    </>}
  </fieldset>;
}
