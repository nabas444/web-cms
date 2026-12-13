import { Icons } from '../icons.js';

export function FileUpload({
  id,
  label,
  accept = 'image/jpeg,image/png,application/pdf',
  maxMb = 5,
  files = [],
  onSelectFile,
  onRemoveFile,
  error = null,
}) {
  function handleChange(e) {
    const file = e.target.files?.[0];
    if (file && onSelectFile) {
      onSelectFile(file);
    }
    e.target.value = '';
  }

  return (
    <div className="space-y-2">
      {label && (
        <label htmlFor={id} className="block text-xs font-semibold text-ink">
          {label}
        </label>
      )}
      <label
        htmlFor={id}
        className="flex min-h-[46px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-border-strong bg-surface-subtle/60 px-4 py-3 text-sm font-medium text-brand-text transition hover:border-brand hover:bg-surface-subtle"
      >
        <Icons.Upload aria-hidden="true" className="h-4 w-4" />
        <span>Choose file (JPG, PNG or PDF · max {maxMb} MB)</span>
        <input id={id} type="file" accept={accept} onChange={handleChange} className="sr-only" />
      </label>
      {files.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {files.map((f) => (
            <li
              key={f.fileId || f.name}
              className="inline-flex items-center gap-2 rounded-full border border-border bg-surface px-3 py-1 text-xs text-ink"
            >
              <Icons.FileText aria-hidden="true" className="h-3.5 w-3.5 text-ink-subtle" />
              <span>{f.originalName || f.name}</span>
              {onRemoveFile && (
                <button
                  type="button"
                  onClick={() => onRemoveFile(f)}
                  aria-label={`Remove ${f.originalName || f.name}`}
                  className="text-ink-subtle transition hover:text-status-danger-text"
                >
                  <Icons.X aria-hidden="true" className="h-3.5 w-3.5" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="text-xs font-medium text-status-danger-text">
          {error}
        </p>
      )}
    </div>
  );
}
