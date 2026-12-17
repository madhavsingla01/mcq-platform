import { useEffect, useId, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import './MobileFileUploadPopup.css';

export default function MobileFileUploadPopup({ title, description, accept, disabled = false, onFilesSelected, children }) {
  const [isOpen, setIsOpen] = useState(false);
  const [isDragActive, setIsDragActive] = useState(false);
  const dialogRef = useRef(null);
  const inputRef = useRef(null);
  const dragDepth = useRef(0);
  const id = useId();

  useEffect(() => {
    if (!isOpen) return;
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, [isOpen]);

  const open = () => {
    if (!disabled) setIsOpen(true);
  };

  const selectFiles = (files) => {
    const selected = Array.from(files || []);
    if (!selected.length) return;
    setIsOpen(false);
    onFilesSelected(selected.slice(0, 1));
  };

  const handleDragEnter = (event) => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    event.stopPropagation();
    if (++dragDepth.current === 1) setIsDragActive(true);
  };

  const handleDragLeave = (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (dragDepth.current > 0 && --dragDepth.current === 0) setIsDragActive(false);
  };

  const handleDragOver = (event) => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    event.stopPropagation();
  };

  const handleDrop = (event) => {
    event.preventDefault();
    event.stopPropagation();
    dragDepth.current = 0;
    setIsDragActive(false);
    selectFiles(event.dataTransfer.files);
  };

  return (
    <>
      {children({ open, isOpen, disabled })}
      <dialog
        ref={dialogRef}
        className="qf-mobile-file-upload-popup"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-description`}
        onCancel={(event) => {
          event.preventDefault();
          setIsOpen(false);
        }}
      >
        <header>
          <h2 id={`${id}-title`}>{title}</h2>
          <p id={`${id}-description`}>{description}</p>
        </header>
        <div
          className={`qf-mobile-file-upload-dropzone${isDragActive ? ' active' : ''}`}
          onDragEnter={handleDragEnter}
          onDragLeave={handleDragLeave}
          onDragOver={handleDragOver}
          onDrop={handleDrop}
        >
          <span>Upload</span>
          <button
            type="button"
            className="qf-mobile-file-upload-browse"
            onClick={() => inputRef.current?.click()}
            disabled={disabled}
            autoFocus
            aria-label="Choose file to upload"
          >
            <Upload size={30} aria-hidden="true" />
          </button>
          <span>Choose a file or drop it here</span>
          <input
            ref={inputRef}
            type="file"
            accept={accept}
            hidden
            disabled={disabled}
            onChange={(event) => {
              selectFiles(event.target.files);
              event.target.value = '';
            }}
          />
        </div>
        <footer>
          <button type="button" onClick={() => setIsOpen(false)}>Cancel</button>
        </footer>
      </dialog>
    </>
  );
}
