import { fireEvent, screen } from '@testing-library/react';

/**
 * Opens a searchable Select combobox, clicks the option with matching data-value,
 * and closes the listbox cleanly (mirroring real user interaction).
 */
export function selectComboboxOption(input, value) {
  fireEvent.click(input);
  const listbox = screen.getByRole('listbox');
  const target = [...listbox.querySelectorAll('[role="option"]')].find(
    (el) => (el.getAttribute('data-value') ?? '') === String(value)
  );
  if (!target) {
    throw new Error(
      `Option with value "${value}" not found in listbox for "${input.getAttribute('aria-label') || input.id}".`
    );
  }
  fireEvent.click(target);
}

/**
 * Opens a searchable Select combobox, reads all rendered option { value, label } pairs,
 * and closes it via Escape.
 */
export function readComboboxOptions(input) {
  fireEvent.click(input);
  const listbox = screen.getByRole('listbox');
  const items = [...listbox.querySelectorAll('[role="option"]')].map((el) => ({
    value: el.getAttribute('data-value') ?? '',
    label: el.textContent ?? '',
  }));
  fireEvent.keyDown(input, { key: 'Escape' });
  return items;
}
