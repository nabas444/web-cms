import { useEffect, useRef, useState } from 'react';
import { Icons } from '../../design-system/icons.js';
import { Button, Dialog, InfoBanner } from '../../design-system/components/index.js';

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_BYTES = 2 * 1024 * 1024;

export function validatePhotoFile(file) {
  if (!file) return 'Choose an image file to upload.';
  if (!ALLOWED_TYPES.includes(file.type)) {
    return 'Unsupported format. Please choose a JPEG, PNG, or WebP image.';
  }
  if (file.size > MAX_BYTES) {
    return 'File is larger than 2 MB. Please choose a smaller image.';
  }
  return null;
}

async function renderCroppedBlob(imageUrl, zoom) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const size = 400;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas unavailable'));
        return;
      }
      const minSide = Math.min(img.naturalWidth, img.naturalHeight);
      const cropSide = minSide / zoom;
      const sx = (img.naturalWidth - cropSide) / 2;
      const sy = (img.naturalHeight - cropSide) / 2;
      ctx.drawImage(img, sx, sy, cropSide, cropSide, 0, 0, size, size);
      canvas.toBlob(
        (blob) => {
          if (!blob) reject(new Error('Could not process image'));
          else resolve(blob);
        },
        'image/jpeg',
        0.9
      );
    };
    img.onerror = () => reject(new Error('Could not read image preview'));
    img.src = imageUrl;
  });
}

/**
 * Profile photo upload, circular crop, replace, and remove dialog for all roles.
 * Supports drag-and-drop, JPEG/PNG/WebP validation (max 2 MB), zoom slider, Reset, Remove, and Apply.
 */
export function PhotoEditDialog({ open, onClose, onApply, hasCurrentPhoto = false, onRemove = null }) {
  const inputRef = useRef(null);
  const [selectedFile, setSelectedFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [zoom, setZoom] = useState(1);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [removing, setRemoving] = useState(false);

  useEffect(() => {
    if (!open) {
      setSelectedFile(null);
      setPreviewUrl(null);
      setZoom(1);
      setError(null);
      setDragging(false);
    }
  }, [open]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  function handleFile(file) {
    const validationErr = validatePhotoFile(file);
    if (validationErr) {
      setError(validationErr);
      setSelectedFile(null);
      setPreviewUrl(null);
      return;
    }
    setError(null);
    setSelectedFile(file);
    setZoom(1);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(URL.createObjectURL(file));
  }

  function handleDrop(e) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) handleFile(file);
  }

  function handleReset() {
    setZoom(1);
    setError(null);
  }

  async function handleApply() {
    if (!selectedFile) {
      setError('Choose an image file first.');
      return;
    }
    setUploading(true);
    setError(null);
    try {
      let uploadFile = selectedFile;
      if (previewUrl && typeof document !== 'undefined') {
        try {
          const blob = await renderCroppedBlob(previewUrl, zoom);
          uploadFile = new File([blob], 'profile-photo.jpg', { type: 'image/jpeg' });
        } catch {
          // Fallback to original file if canvas crop unavailable (e.g. jsdom)
          uploadFile = selectedFile;
        }
      }
      await onApply(uploadFile);
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to upload photo.');
    } finally {
      setUploading(false);
    }
  }

  async function handleRemove() {
    if (!onRemove) return;
    setRemoving(true);
    setError(null);
    try {
      await onRemove();
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to remove photo.');
    } finally {
      setRemoving(false);
    }
  }

  return (
    <Dialog
      open={open}
      title="Edit profile photo"
      onClose={onClose}
      footer={
        <>
          {hasCurrentPhoto && onRemove && (
            <Button
              variant="danger-outline"
              loading={removing}
              disabled={uploading}
              onClick={handleRemove}
            >
              Remove photo
            </Button>
          )}
          <Button variant="secondary" onClick={handleReset} disabled={!selectedFile || uploading || removing}>
            Reset
          </Button>
          <Button variant="secondary" onClick={onClose} disabled={uploading || removing}>
            Cancel
          </Button>
          <Button variant="primary" loading={uploading} disabled={!selectedFile || removing} onClick={handleApply}>
            Apply
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-xs text-ink-muted">
          Upload a JPEG, PNG, or WebP photo up to 2 MB. Photos are resized automatically.
        </p>

        {error && <InfoBanner tone="danger">{error}</InfoBanner>}

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          className={`flex flex-col items-center justify-center rounded-2xl border-2 border-dashed p-5 text-center transition ${
            dragging
              ? 'border-brand bg-brand-soft'
              : 'border-border-strong bg-surface-subtle hover:border-brand/50'
          }`}
        >
          {previewUrl ? (
            <div className="space-y-3">
              <div className="mx-auto h-36 w-36 overflow-hidden rounded-full border-2 border-brand/40 bg-surface shadow-card">
                <img
                  src={previewUrl}
                  alt="Circular crop preview"
                  style={{ transform: `scale(${zoom})` }}
                  className="h-full w-full object-cover transition-transform duration-150"
                />
              </div>
              <div className="flex items-center justify-center gap-2">
                <Icons.ZoomOut aria-hidden="true" className="h-4 w-4 text-ink-subtle" />
                <label htmlFor="photo-zoom-slider" className="sr-only">
                  Zoom preview
                </label>
                <input
                  id="photo-zoom-slider"
                  type="range"
                  min="1"
                  max="2.5"
                  step="0.05"
                  value={zoom}
                  onChange={(e) => setZoom(Number(e.target.value))}
                  className="w-40 accent-brand"
                />
                <Icons.ZoomIn aria-hidden="true" className="h-4 w-4 text-ink-subtle" />
              </div>
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className="text-xs font-semibold text-brand-text hover:underline"
              >
                Choose a different image
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-brand-soft text-brand-text">
                <Icons.Upload aria-hidden="true" className="h-5 w-5" />
              </span>
              <p className="text-sm font-semibold text-ink">Drag and drop your photo here</p>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => inputRef.current?.click()}
              >
                Choose file
              </Button>
            </div>
          )}

          <input
            ref={inputRef}
            id="profile-photo-file-input"
            aria-label="Choose profile photo file"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleFile(f);
              e.target.value = '';
            }}
            className="sr-only"
          />
        </div>
      </div>
    </Dialog>
  );
}
