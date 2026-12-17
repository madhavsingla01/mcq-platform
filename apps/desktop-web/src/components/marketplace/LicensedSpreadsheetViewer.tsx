import { useEffect, useId, useState } from 'react';
import { isAxiosError } from 'axios';
import { SpreadsheetPageResponse, type SpreadsheetPageData } from '../../../../../contracts/v1/media.js';
import api from '../../api/axios';
import './LicensedSpreadsheetViewer.css';

export default function LicensedSpreadsheetViewer({ assetId, listingId, onClose }: {
  assetId: string; listingId: string; onClose: () => void;
}) {
  const caption = useId();
  const [selection, setSelection] = useState({ sheet: 0, page: 0, columnPage: 0 });
  const [data, setData] = useState<SpreadsheetPageData>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  useEffect(() => { setSelection({ sheet: 0, page: 0, columnPage: 0 }); }, [assetId, listingId]);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(''); setData(undefined);
    void api.get<unknown>(`/media/assets/${encodeURIComponent(assetId)}/spreadsheet`, {
      params: { listingId, ...selection }, signal: controller.signal,
    }).then(response => {
      const result = SpreadsheetPageResponse.parse(response.data).data;
      if (!controller.signal.aborted) setData(result);
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) setError(isAxiosError(cause) && (cause.response?.status === 401 || cause.response?.status === 403)
        ? 'Your access to this resource is no longer available.' : 'The spreadsheet could not load. Try again.');
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [assetId, listingId, selection, retry]);
  return <section className="marketplace-licensed-sheet" aria-label="Licensed spreadsheet" aria-busy={loading}>
    <header><h3>{data?.name || 'Spreadsheet'}</h3><button type="button" onClick={onClose}>Close spreadsheet</button></header>
    {loading && <p role="status">Loading spreadsheet…</p>}
    {error && <div><p role="alert">{error}</p><button type="button" onClick={() => setRetry(value => value + 1)}>Try again</button></div>}
    {data && <>
      <label>Worksheet<select value={selection.sheet} onChange={event =>
        setSelection({ sheet: Number(event.target.value), page: 0, columnPage: 0 })}>
        {data.sheets.map(sheet => <option key={sheet.index} value={sheet.index}>{sheet.name}</option>)}
      </select></label>
      <div role="group" aria-label="Spreadsheet navigation" className="marketplace-sheet-navigation">
        <button type="button" disabled={data.page === 0} onClick={() => setSelection(value => ({ ...value, page: value.page - 1 }))}>Previous rows</button>
        <span>{data.totalRows ? `Rows ${data.page * data.rowLimit + 1}–${Math.min((data.page + 1) * data.rowLimit, data.totalRows)} of ${data.totalRows}` : '0 rows'}</span>
        <button type="button" disabled={(data.page + 1) * data.rowLimit >= data.totalRows}
          onClick={() => setSelection(value => ({ ...value, page: value.page + 1 }))}>Next rows</button>
        <button type="button" disabled={data.columnPage === 0} onClick={() => setSelection(value => ({ ...value, columnPage: value.columnPage - 1 }))}>Previous columns</button>
        <span>{data.totalColumns ? `Columns ${data.columnPage * data.columnLimit + 1}–${Math.min((data.columnPage + 1) * data.columnLimit, data.totalColumns)} of ${data.totalColumns}` : '0 columns'}</span>
        <button type="button" disabled={(data.columnPage + 1) * data.columnLimit >= data.totalColumns}
          onClick={() => setSelection(value => ({ ...value, columnPage: value.columnPage + 1 }))}>Next columns</button>
      </div>
      {data.rows.length ? <div className="marketplace-licensed-grid" tabIndex={0} role="region" aria-labelledby={caption}>
        <table><caption id={caption}>{data.sheets[data.sheet]?.name || 'Worksheet'} · licensed content</caption>
          <thead><tr><th scope="col">Row</th>{data.headers.map((header, column) => <th scope="col" key={column}>{header || `Column ${data.columnPage * data.columnLimit + column + 1}`}</th>)}</tr></thead>
          <tbody>{data.rows.map((row, index) => <tr key={index}><th scope="row">{data.page * data.rowLimit + index + 1}</th>
            {row.map((cell, column) => <td key={column}>{cell}</td>)}
          </tr>)}</tbody>
        </table>
      </div> : <p>No populated cells in this worksheet.</p>}
      {data.limited && <p>Viewer limits apply: up to {data.rowCap.toLocaleString()} rows per sheet, 50 sheets, and {data.cellLimit} characters per cell. Original downloads follow your license.</p>}
    </>}
  </section>;
}
