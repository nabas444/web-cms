import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Field } from './Field.jsx';
import { Icons } from '../icons.js';

/**
 * Pure case-insensitive filter + rank helper:
 * - Empty query returns all options in their original order.
 * - Non-empty query returns options starting with the query first,
 *   followed by options containing the query (preserving relative order).
 */
export function filterAndRankOptions(options, rawQuery) {
  const q = String(rawQuery ?? '').trim().toLowerCase();
  if (!q) return options;

  const startsWith = [];
  const contains = [];
  for (const opt of options) {
    const label = String(opt.label ?? '').toLowerCase();
    if (label.startsWith(q)) {
      startsWith.push(opt);
    } else if (label.includes(q)) {
      contains.push(opt);
    }
  }
  return [...startsWith, ...contains];
}

function findNextEnabledIndex(list, startIndex, delta) {
  if (list.length === 0) return -1;
  let idx = startIndex;
  for (let i = 0; i < list.length; i += 1) {
    idx = (idx + delta + list.length) % list.length;
    if (!list[idx]?.disabled) return idx;
  }
  return -1;
}

function findFirstEnabledIndex(list) {
  return list.findIndex((o) => !o?.disabled);
}

function findLastEnabledIndex(list) {
  for (let i = list.length - 1; i >= 0; i -= 1) {
    if (!list[i]?.disabled) return i;
  }
  return -1;
}

const SIZE_CLASSES = {
  default: 'min-h-[42px] rounded-xl px-3 pr-9 py-2 text-sm',
  sm: 'min-h-[36px] rounded-xl px-3 pr-8 py-1.5 text-xs font-medium',
  pill: 'h-9 rounded-full px-3 pr-8 py-1 text-xs font-semibold',
};

/**
 * Reusable accessible searchable dropdown (W3C ARIA Combobox pattern).
 * Drop-in replacement for native <select> and design-system <Select>.
 * Renders the listbox in a fixed portal so it is never clipped inside dialogs or tables.
 */
export function Select({
  id,
  name,
  label,
  options = [],
  placeholder,
  value,
  defaultValue,
  onChange,
  onBlur,
  error,
  help,
  required = false,
  disabled = false,
  size = 'default',
  className = '',
  wrapperClassName = '',
  noMatchesText = 'No matches',
  'aria-label': ariaLabel,
  'aria-describedby': ariaDescribedBy,
  title,
  leadingIcon = null,
}) {
  const autoId = useId();
  const inputId = id || `select-${autoId}`;
  const listboxId = `${inputId}-listbox`;

  const isControlled = value !== undefined;
  const [internalValue, setInternalValue] = useState(
    defaultValue !== undefined ? String(defaultValue) : ''
  );
  const currentValue = isControlled ? String(value ?? '') : internalValue;

  const normalizedOptions = useMemo(() => {
    const mapped = (options || []).map((opt) => ({
      value: String(opt.value ?? ''),
      label: String(opt.label ?? ''),
      disabled: Boolean(opt.disabled),
    }));
    if (placeholder && !mapped.some((o) => o.value === '')) {
      return [{ value: '', label: String(placeholder), disabled: false, isPlaceholder: true }, ...mapped];
    }
    return mapped;
  }, [options, placeholder]);

  const selectedOption = useMemo(
    () => normalizedOptions.find((o) => o.value === currentValue) || null,
    [normalizedOptions, currentValue]
  );

  const [isOpen, setIsOpen] = useState(false);
  const [isFiltering, setIsFiltering] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(-1);
  const [menuStyle, setMenuStyle] = useState(null);

  const containerRef = useRef(null);
  const inputRef = useRef(null);
  const menuRef = useRef(null);

  const filteredOptions = useMemo(
    () => (isFiltering ? filterAndRankOptions(normalizedOptions, query) : normalizedOptions),
    [normalizedOptions, isFiltering, query]
  );

  // Close automatically if disabled becomes true
  useEffect(() => {
    if (disabled && isOpen) {
      setIsOpen(false);
      setIsFiltering(false);
      setQuery('');
    }
  }, [disabled, isOpen]);

  const commitOption = useCallback(
    (opt) => {
      if (!opt || opt.disabled) return;
      const nextVal = String(opt.value);
      if (!isControlled) {
        setInternalValue(nextVal);
      }
      setIsOpen(false);
      setIsFiltering(false);
      setQuery('');
      setActiveIndex(-1);
      if (onChange) {
        onChange({
          target: { value: nextVal, name: name ?? '', id: inputId },
          currentTarget: { value: nextVal, name: name ?? '', id: inputId },
        });
      }
    },
    [isControlled, onChange, name, inputId]
  );

  const closeAndReset = useCallback(() => {
    setIsOpen(false);
    setIsFiltering(false);
    setQuery('');
    setActiveIndex(-1);
  }, []);

  const openMenu = useCallback(
    (startFiltering = false, initialQuery = '') => {
      if (disabled) return;
      setIsOpen(true);
      setIsFiltering(startFiltering);
      if (startFiltering) {
        setQuery(initialQuery);
        const list = filterAndRankOptions(normalizedOptions, initialQuery);
        setActiveIndex(findFirstEnabledIndex(list));
      } else {
        setQuery(selectedOption ? selectedOption.label : '');
        const selIdx = normalizedOptions.findIndex((o) => o.value === currentValue && !o.disabled);
        setActiveIndex(selIdx >= 0 ? selIdx : findFirstEnabledIndex(normalizedOptions));
      }
    },
    [disabled, normalizedOptions, selectedOption, currentValue]
  );

  // Keep activeIndex valid whenever filteredOptions change while open
  useEffect(() => {
    if (!isOpen) return;
    if (filteredOptions.length === 0) {
      setActiveIndex(-1);
      return;
    }
    if (activeIndex < 0 || activeIndex >= filteredOptions.length || filteredOptions[activeIndex]?.disabled) {
      setActiveIndex(findFirstEnabledIndex(filteredOptions));
    }
  }, [isOpen, filteredOptions, activeIndex]);

  // Compute portal menu coordinates relative to viewport
  const updateMenuPosition = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const viewportH = window.innerHeight || 768;
    const viewportW = window.innerWidth || 1024;
    const margin = 8;
    const gap = 4;
    const desiredMaxH = 240;

    const spaceBelow = Math.max(0, viewportH - rect.bottom - margin - gap);
    const spaceAbove = Math.max(0, rect.top - margin - gap);
    const openUpward = spaceBelow < 180 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(110, Math.min(desiredMaxH, openUpward ? spaceAbove : spaceBelow));

    const width = Math.min(Math.max(rect.width, 180), viewportW - margin * 2);
    const left = Math.min(Math.max(rect.left, margin), Math.max(margin, viewportW - width - margin));

    setMenuStyle({
      position: 'fixed',
      left,
      width,
      maxHeight,
      ...(openUpward
        ? { bottom: Math.max(margin, viewportH - rect.top + gap), top: 'auto' }
        : { top: rect.bottom + gap, bottom: 'auto' }),
      zIndex: 70,
    });
  }, []);

  useLayoutEffect(() => {
    if (!isOpen) return undefined;
    updateMenuPosition();
    const onScrollOrResize = () => updateMenuPosition();
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    return () => {
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
    };
  }, [isOpen, updateMenuPosition, filteredOptions.length]);

  // Close on outside click
  useEffect(() => {
    if (!isOpen) return undefined;
    function handleOutsidePointer(e) {
      if (
        containerRef.current?.contains(e.target) ||
        menuRef.current?.contains(e.target)
      ) {
        return;
      }
      closeAndReset();
    }
    document.addEventListener('mousedown', handleOutsidePointer);
    document.addEventListener('touchstart', handleOutsidePointer);
    return () => {
      document.removeEventListener('mousedown', handleOutsidePointer);
      document.removeEventListener('touchstart', handleOutsidePointer);
    };
  }, [isOpen, closeAndReset]);

  // Scroll highlighted option into view
  useEffect(() => {
    if (!isOpen || activeIndex < 0 || !menuRef.current) return;
    const activeEl = menuRef.current.querySelector(`[data-option-index="${activeIndex}"]`);
    if (activeEl && typeof activeEl.scrollIntoView === 'function') {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }, [isOpen, activeIndex]);

  const handleInputChange = (e) => {
    if (disabled) return;
    const nextText = e.target.value;
    if (!isOpen) {
      openMenu(true, nextText);
      return;
    }
    setIsFiltering(true);
    setQuery(nextText);
    const list = filterAndRankOptions(normalizedOptions, nextText);
    setActiveIndex(findFirstEnabledIndex(list));
  };

  const handleKeyDown = (e) => {
    if (disabled) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!isOpen) {
        openMenu(false);
      } else {
        setActiveIndex((prev) => findNextEnabledIndex(filteredOptions, prev, 1));
      }
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!isOpen) {
        openMenu(false);
      } else {
        setActiveIndex((prev) =>
          findNextEnabledIndex(filteredOptions, prev < 0 ? filteredOptions.length : prev, -1)
        );
      }
      return;
    }

    if (e.key === 'Home' && isOpen) {
      e.preventDefault();
      setActiveIndex(findFirstEnabledIndex(filteredOptions));
      return;
    }

    if (e.key === 'End' && isOpen) {
      e.preventDefault();
      setActiveIndex(findLastEnabledIndex(filteredOptions));
      return;
    }

    if (e.key === 'Enter') {
      if (isOpen) {
        e.preventDefault();
        if (activeIndex >= 0 && filteredOptions[activeIndex] && !filteredOptions[activeIndex].disabled) {
          commitOption(filteredOptions[activeIndex]);
        }
      }
      return;
    }

    if (e.key === 'Escape') {
      if (isOpen) {
        e.preventDefault();
        e.stopPropagation();
        closeAndReset();
      }
      return;
    }

    if (e.key === 'Tab') {
      if (isOpen) {
        closeAndReset();
      }
    }
  };

  const handleBlur = (e) => {
    // Keep open if focus moved into the portal listbox
    if (menuRef.current?.contains(e.relatedTarget)) return;
    if (isOpen) {
      closeAndReset();
    }
    if (onBlur) onBlur(e);
  };

  const displayValue = isOpen
    ? query
    : selectedOption
      ? selectedOption.label
      : '';

  const effectivePlaceholder =
    placeholder ||
    (selectedOption?.value === '' ? selectedOption.label : '') ||
    'Type to search…';

  const activeOptionId =
    isOpen && activeIndex >= 0 && filteredOptions[activeIndex]
      ? `${inputId}-opt-${activeIndex}`
      : undefined;

  const isPill = size === 'pill';
  const sizeClass = SIZE_CLASSES[size] || SIZE_CLASSES.default;

  const inputClassName = isPill
    ? `${sizeClass} w-full cursor-pointer border border-status-info-border bg-status-info-bg text-status-info-text placeholder:text-status-info-text/70 transition focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30 disabled:cursor-not-allowed disabled:opacity-60 ${
        leadingIcon ? 'pl-8' : ''
      } ${className}`
    : `${sizeClass} w-full border bg-surface text-ink placeholder:text-ink-placeholder transition focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30 disabled:cursor-not-allowed disabled:bg-surface-disabled disabled:text-ink-disabled ${
        error ? 'border-status-danger' : 'border-border-strong'
      } ${leadingIcon ? 'pl-8' : ''} ${className}`;

  const comboboxControl = (
    <div ref={containerRef} className={`relative ${wrapperClassName}`}>
      {name && (
        <input type="hidden" name={name} value={currentValue} disabled={disabled} />
      )}
      {required && (
        <input
          type="text"
          tabIndex={-1}
          aria-hidden="true"
          required
          disabled={disabled}
          value={currentValue}
          onChange={() => {}}
          className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
        />
      )}
      {leadingIcon && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2"
        >
          {leadingIcon}
        </span>
      )}
      <input
        ref={inputRef}
        id={inputId}
        type="text"
        role="combobox"
        autoComplete="off"
        spellCheck="false"
        aria-autocomplete="list"
        aria-expanded={isOpen}
        aria-controls={listboxId}
        aria-activedescendant={activeOptionId}
        aria-invalid={error ? 'true' : undefined}
        aria-required={required ? 'true' : undefined}
        aria-label={ariaLabel}
        aria-describedby={ariaDescribedBy}
        title={title || (selectedOption ? selectedOption.label : undefined)}
        disabled={disabled}
        value={displayValue}
        placeholder={effectivePlaceholder}
        onChange={handleInputChange}
        onKeyDown={handleKeyDown}
        onBlur={handleBlur}
        onClick={() => {
          if (disabled) return;
          if (!isOpen) {
            openMenu(false);
            if (inputRef.current && typeof inputRef.current.select === 'function') {
              requestAnimationFrame(() => inputRef.current?.select());
            }
          }
        }}
        className={inputClassName}
      />
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        disabled={disabled}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          if (disabled) return;
          if (isOpen) {
            closeAndReset();
          } else {
            openMenu(false);
            inputRef.current?.focus();
            if (inputRef.current && typeof inputRef.current.select === 'function') {
              requestAnimationFrame(() => inputRef.current?.select());
            }
          }
        }}
        className={`absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg transition disabled:cursor-not-allowed ${
          isPill
            ? 'text-status-info-text hover:bg-status-info-text/10'
            : 'text-ink-muted hover:bg-surface-subtle hover:text-ink'
        }`}
      >
        <Icons.ChevronDown
          aria-hidden="true"
          className={`h-4 w-4 transition-transform duration-150 motion-reduce:transition-none ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      {isOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <ul
            ref={menuRef}
            id={listboxId}
            role="listbox"
            aria-label={label || ariaLabel || 'Options'}
            style={menuStyle || { position: 'fixed', zIndex: 70 }}
            className="overflow-y-auto overscroll-contain rounded-xl border border-border-strong bg-surface p-1 shadow-tooltip"
          >
            {filteredOptions.length === 0 ? (
              <li
                role="status"
                aria-live="polite"
                className="px-3 py-2.5 text-center text-sm text-ink-muted"
              >
                {noMatchesText}
              </li>
            ) : (
              filteredOptions.map((opt, idx) => {
                const isSelected = opt.value === currentValue;
                const isActive = idx === activeIndex;
                return (
                  <li
                    key={`${opt.value}-${idx}`}
                    id={`${inputId}-opt-${idx}`}
                    role="option"
                    aria-selected={isSelected}
                    aria-disabled={opt.disabled ? 'true' : undefined}
                    data-value={opt.value}
                    data-option-index={idx}
                    onMouseDown={(e) => {
                      e.preventDefault();
                    }}
                    onMouseEnter={() => {
                      if (!opt.disabled) setActiveIndex(idx);
                    }}
                    onClick={() => {
                      if (!opt.disabled) commitOption(opt);
                    }}
                    className={`flex min-h-[40px] cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm transition ${
                      opt.disabled
                        ? 'cursor-not-allowed text-ink-disabled opacity-60'
                        : isActive
                          ? 'bg-brand-soft text-brand-text'
                          : isSelected
                            ? 'bg-surface-subtle font-medium text-ink'
                            : 'text-ink hover:bg-surface-subtle'
                    }`}
                  >
                    <span className="min-w-0 flex-1 break-words">{opt.label}</span>
                    {isSelected && (
                      <Icons.Check
                        aria-hidden="true"
                        className="h-4 w-4 shrink-0 text-brand-text"
                      />
                    )}
                  </li>
                );
              })
            )}
          </ul>,
          document.body
        )}
    </div>
  );

  if (!label && !help && !error) {
    return comboboxControl;
  }

  return (
    <Field id={inputId} label={label} required={required} help={help} error={error}>
      {comboboxControl}
    </Field>
  );
}
