import { useId, useState } from 'react';
import { UploadCloud } from 'lucide-react';
import FileUploadPopup from './FileUploadPopup';
import './FileDropzone.css';

export default function FileDropzone({ onFileDrop, accept = ".pdf,.xlsx,.xls,.csv,.json", maxSize = 10485760 }) {
  const [error, setError] = useState('');
  const descriptionId = useId();

  const validateAndProcess = (file) => {
    setError('');
    if (!file) return;

    if (file.size <= 0) {
      setError('File is empty (0 bytes). Please upload a valid file.');
      return;
    }

    const forbiddenExts = ['.exe', '.dmg', '.bat', '.sh', '.bin', '.cmd'];
    const filenameLower = file.name.toLowerCase();
    if (forbiddenExts.some(fExt => filenameLower.endsWith(fExt))) {
      setError('Executable and binary scripts are strictly prohibited.');
      return;
    }

    if (file.size > maxSize) {
      setError(`File is too large. Max size is ${Math.round(maxSize / 1024 / 1024)}MB`);
      return;
    }

    const lastDot = file.name.lastIndexOf('.');
    const ext = lastDot !== -1 ? file.name.substring(lastDot).toLowerCase().trim() : '';
    const acceptedExts = accept.split(',').map(e => e.trim().toLowerCase());
    
    if (ext && !acceptedExts.includes(ext) && !acceptedExts.includes(file.type?.toLowerCase())) {
       setError(`File type not supported. Allowed: ${accept}`);
       return;
    }

    onFileDrop(file);
  };

  const formatLabels = {
    '.pdf': 'PDF',
    '.xlsx': 'XLSX',
    '.xls': 'XLS',
    '.csv': 'CSV',
    '.json': 'JSON',
  };

  const supportedText = accept
    .split(',')
    .map(e => formatLabels[e.trim().toLowerCase()] || e.trim().replace('.', '').toUpperCase())
    .join(' • ');

  return (
    <FileUploadPopup
      title="Upload educational resource"
      description={`Choose a supported file. Maximum size: ${Math.round(maxSize / 1024 / 1024)} MB.`}
      accept={accept}
      onFilesSelected={files => validateAndProcess(files[0])}
    >
      {({ open }) => (
        <div className="qf-dropzone-wrapper">
          <button type="button" className="qf-dropzone" onClick={open} aria-describedby={descriptionId}>
            <span className="qf-dropzone-icon apple-squircle">
              <UploadCloud size={32} aria-hidden="true" />
            </span>
            <span className="qf-dropzone-title">Upload a file</span>
          </button>
          <span id={descriptionId} className="qf-dropzone-subtitle">{supportedText}</span>
          {error && <div role="alert" className="qf-dropzone-error">{error}</div>}
        </div>
      )}
    </FileUploadPopup>
  );
}
