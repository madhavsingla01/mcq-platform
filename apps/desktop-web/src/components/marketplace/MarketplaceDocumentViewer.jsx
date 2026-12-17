import { useEffect, useState } from 'react';
import './MarketplaceDocumentViewer.css';

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

export default function MarketplaceDocumentViewer({ item, label = 'Resource preview' }) {
  const pages = item?.preview?.pdf?.pages || [];
  const spreadsheet = item?.preview?.spreadsheet;
  const questions = item?.preview?.mcq?.sampleQuestions || (Array.isArray(item?.preview) ? item.preview : []);
  const [page, setPage] = useState(0);
  const [zoom, setZoom] = useState(100);
  useEffect(() => { setPage(0); setZoom(100); }, [item]);

  if (pages.length) return <section className="marketplace-document-viewer" aria-label={label}>
    <div className="marketplace-document-controls" role="group" aria-label="Document controls">
      <button type="button" disabled={page === 0} onClick={() => setPage(index => index - 1)}>Previous page</button>
      <span aria-live="polite">Page {page + 1} of {pages.length} preview pages</span>
      <button type="button" disabled={page >= pages.length - 1} onClick={() => setPage(index => index + 1)}>Next page</button>
      <button type="button" disabled={zoom <= 75} onClick={() => setZoom(value => clamp(value - 25, 75, 200))}>Zoom out</button>
      <output aria-label="Zoom level">{zoom}%</output>
      <button type="button" disabled={zoom >= 200} onClick={() => setZoom(value => clamp(value + 25, 75, 200))}>Zoom in</button>
    </div>
    <div className="marketplace-document-scroll">
      <article className="marketplace-pdf-page" style={{ fontSize: `${zoom}%` }} aria-label={`Preview page ${pages[page]?.pageNumber || page + 1}`}>
        <p className="marketplace-pdf-page-number">Page {pages[page]?.pageNumber || page + 1}</p>
        <p className="marketplace-pdf-page-text">{pages[page]?.textSnippet || 'No extractable text is available for this preview page.'}</p>
        <p className="marketplace-pdf-watermark">{pages[page]?.watermark || 'QUIZFOCUS PREVIEW'}</p>
      </article>
    </div>
    <p className="marketplace-preview-note">Limited text preview. The original document requires access.</p>
  </section>;

  if (spreadsheet) {
    const headers = (spreadsheet.headers || []).slice(0, 20);
    const rows = (spreadsheet.sampleRows || []).slice(0, 10);
    return <section className="marketplace-document-viewer" aria-label={label}>
      <p>{spreadsheet.sheetName || 'Sheet'} · {item.metadata?.rowCount ?? spreadsheet.totalRows ?? 0} rows · {item.metadata?.columnCount ?? headers.length} columns</p>
      <div className="marketplace-sheet-scroll"><table>
        <caption>Sample rows from {spreadsheet.sheetName || 'spreadsheet'}</caption>
        <thead><tr>{headers.map((header, index) => <th scope="col" key={`${header}-${index}`}>{header}</th>)}</tr></thead>
        <tbody>{rows.map((row, index) => <tr key={index}>{headers.map((header, column) =>
          <td key={`${header}-${column}`}>{String(row?.[header] ?? '')}</td>)}</tr>)}</tbody>
      </table></div>
      <p className="marketplace-preview-note">Showing up to ten sanitized rows.</p>
    </section>;
  }

  if (questions.length) return <section className="marketplace-document-viewer" aria-label={label}>
    <ol className="marketplace-preview-questions">{questions.slice(0, 3).map((question, index) => <li key={index}>
      <p>{question.prompt}</p>
      <ul>{(question.options || []).slice(0, 6).map((option, choice) => <li key={choice}>{option}</li>)}</ul>
    </li>)}</ol>
    <p className="marketplace-preview-note">Sample questions only. Answers and explanations are hidden.</p>
  </section>;

  return <p className="marketplace-preview-note">A preview is not available for this resource.</p>;
}
