import { useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import SmallPopup from '../ui/SmallPopup';
import './FileUploadPopup.css';

export default function FileUploadPopup({
  title,
  description,
  accept,
  multiple = false,
  disabled = false,
  isOpen: controlledOpen = undefined,
  onOpenChange = undefined,
  onFilesSelected,
  children,
}) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const [isDragActive, setIsDragActive] = useState(false);
  const inputRef = useRef(null);
  const dragDepth = useRef(0);
  const isOpen = controlledOpen ?? uncontrolledOpen;

  const setOpen = (next) => {
    if (controlledOpen === undefined) setUncontrolledOpen(next);
    onOpenChange?.(next);
  };

  const open = () => {
    if (!disabled) setOpen(true);
  };

  const selectFiles = (files) => {
    const selected = Array.from(files || []);
    if (!selected.length) return;
    setOpen(false);
    onFilesSelected(multiple ? selected : selected.slice(0, 1));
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
      {typeof children === 'function' ? children({ open, isOpen, disabled }) : children}
      <SmallPopup
        isOpen={isOpen}
        title={title}
        description={description}
        onClose={() => setOpen(false)}
        className="qf-file-upload-popup"
        actions={<button type="button" onClick={() => setOpen(false)}>Cancel</button>}
      >
        <div
          className={`qf-file-upload-dropzone ${isDragActive ? 'active' : ''}`}
          onDragEnter={handleDragEnter}
          onDragLeave={handleDragLeave}
          onDragOver={handleDragOver}
          onDrop={handleDrop}
        >
          <span className="qf-file-upload-label">Upload</span>
          <button
            type="button"
            className="qf-file-upload-browse"
            onClick={() => inputRef.current?.click()}
            disabled={disabled}
            aria-label="Choose file to upload"
          >
            <Upload size={30} aria-hidden="true" />
          </button>
          <span className="qf-file-upload-hint">Choose a file or drop it here</span>
          <input
            ref={inputRef}
            type="file"
            accept={accept}
            multiple={multiple}
            disabled={disabled}
            hidden
            onChange={(event) => {
              selectFiles(event.target.files);
              event.target.value = '';
            }}
          />
        </div>
      </SmallPopup>
    </>
  );
}
