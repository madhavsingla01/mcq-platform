import { UploadCloud } from 'lucide-react';
import { toast } from 'sonner';
import MobileFileUploadPopup from './MobileFileUploadPopup';

export default function MobileFileDropzone({
  onFileSelect,
  accept = ".pdf,.xlsx,.xls,.csv,.json",
  maxSize = 52428800, // 50MB default
  disabled = false,
}) {
  const formatLabels = [
    { ext: 'PDF', label: 'PDF Document' },
    { ext: 'XLSX', label: 'Excel Workbook' },
    { ext: 'CSV', label: 'CSV Tabular' },
    { ext: 'JSON', label: 'Question Bank' },
  ];

  const validateAndSelect = (file) => {
    if (!file) return;

    if (file.size <= 0) {
      toast.error('File is empty (0 bytes). Please select a valid document.');
      return;
    }

    const forbiddenExts = ['.exe', '.dmg', '.bat', '.sh', '.bin', '.cmd'];
    const nameLower = file.name.toLowerCase();
    if (forbiddenExts.some(ext => nameLower.endsWith(ext))) {
      toast.error('Executable scripts and binaries are strictly prohibited.');
      return;
    }

    if (file.size > maxSize) {
      const maxMb = Math.round(maxSize / (1024 * 1024));
      toast.error(`File is too large. Maximum size is ${maxMb}MB.`);
      return;
    }

    const lastDot = file.name.lastIndexOf('.');
    const ext = lastDot !== -1 ? file.name.substring(lastDot).toLowerCase().trim() : '';
    const acceptedExts = accept.split(',').map(e => e.trim().toLowerCase());

    if (ext && !acceptedExts.includes(ext) && !acceptedExts.includes(file.type?.toLowerCase())) {
      toast.error(`Unsupported file type. Allowed formats: ${accept}`);
      return;
    }

    onFileSelect(file);
  };

  return (
    <MobileFileUploadPopup
      title="Upload educational resource"
      description={`Choose a supported file. Maximum ${Math.round(maxSize / (1024 * 1024))} MB per document.`}
      accept={accept}
      disabled={disabled}
      onFilesSelected={files => validateAndSelect(files[0])}
    >
      {({ open, isOpen }) => <button
        type="button"
        className={`mobile-card qf-mobile-dropzone ${disabled ? 'disabled' : ''}`}
        onClick={open}
        disabled={disabled}
        aria-label="Upload educational resource"
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        style={{
          border: '2px dashed rgba(255, 255, 255, 0.16)',
          borderRadius: 'var(--radius-card, 20px)',
          padding: '32px 20px',
          textAlign: 'center',
          background: 'var(--bg-card, #121214)',
          color: '#ffffff',
          font: 'inherit',
          cursor: disabled ? 'not-allowed' : 'pointer',
          touchAction: 'manipulation',
          WebkitTapHighlightColor: 'transparent',
          transition: 'transform var(--duration-fast, 150ms) var(--ease-out, cubic-bezier(0.23, 1, 0.32, 1)), border-color 150ms ease, background-color 150ms ease',
        }}
      >
        <span
          style={{
            width: 58,
            height: 58,
            borderRadius: 16,
            background: 'rgba(255, 69, 0, 0.12)',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: 16,
            color: 'var(--color-accent, #ff4500)',
          }}
        >
          <UploadCloud size={30} aria-hidden="true" />
        </span>

        <span style={{ display: 'block', fontSize: 17, fontWeight: 700, color: '#ffffff', margin: '0 0 6px 0', letterSpacing: '-0.02em' }}>
          Select Educational Resource
        </span>
        <span style={{ display: 'block', fontSize: 13, color: 'var(--color-text-secondary, #a1a1aa)', margin: '0 0 18px 0', lineHeight: 1.4 }}>
          Tap to choose a file
        </span>
        <span style={{ display: 'flex', justifyContent: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 14 }}>
          {formatLabels.map((fmt) => (
            <span key={fmt.ext} style={{
              fontSize: 11, fontWeight: 700, padding: '3px 8px',
              borderRadius: 'var(--radius-pill, 9999px)', background: 'var(--bg-subtle, #1c1c1f)',
              color: 'var(--color-text-secondary, #d4d4d8)', border: '1px solid rgba(255, 255, 255, 0.08)',
            }}>
              {fmt.ext}
            </span>
          ))}
        </span>
        <span style={{ fontSize: 12, color: 'var(--color-text-muted, #71717a)' }}>
          Max {Math.round(maxSize / (1024 * 1024))}MB per document
        </span>
      </button>}
    </MobileFileUploadPopup>
  );
}
