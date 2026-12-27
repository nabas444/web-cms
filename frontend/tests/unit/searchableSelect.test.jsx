// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { Select, filterAndRankOptions } from '../../src/design-system/components/Select.jsx';
import { Dialog } from '../../src/design-system/components/Dialog.jsx';

describe('Task 2: Reusable Searchable Select (ARIA Combobox)', () => {
  const SAMPLE_OPTIONS = [
    { value: '1', label: 'College of Business and Economics' },
    { value: '2', label: 'College of Natural and Computational Sciences' },
    { value: '3', label: 'School of Information Science' },
    { value: '4', label: 'Information Systems Department' },
  ];

  it('ranks startsWith matches before contains matches, ignoring case', () => {
    const ranked = filterAndRankOptions(SAMPLE_OPTIONS, 'info');
    expect(ranked.map((o) => o.label)).toEqual([
      'Information Systems Department',
      'School of Information Science',
    ]);
  });

  it('filters immediately on typing, shows "No matches", and never submits unmatched typed text', () => {
    const onChange = vi.fn();
    const onSubmit = vi.fn((e) => e.preventDefault());

    function Harness() {
      const [val, setVal] = useState('2');
      return (
        <form onSubmit={onSubmit}>
          <Select
            id="college-select"
            label="College"
            value={val}
            onChange={(e) => {
              setVal(e.target.value);
              onChange(e.target.value);
            }}
            options={SAMPLE_OPTIONS}
          />
          <button type="submit">Submit</button>
        </form>
      );
    }

    render(<Harness />);
    const input = screen.getByRole('combobox', { name: /College/i });
    expect(input).toHaveValue('College of Natural and Computational Sciences');

    // Type text matching two options -> startsWith first
    fireEvent.change(input, { target: { value: 'info' } });
    const listbox = screen.getByRole('listbox');
    const opts = within(listbox).getAllByRole('option');
    expect(opts.map((o) => o.textContent)).toEqual([
      'Information Systems Department',
      'School of Information Science',
    ]);

    // Type text matching nothing -> shows "No matches"
    fireEvent.change(input, { target: { value: 'zzzz-not-a-college' } });
    expect(within(screen.getByRole('listbox')).getByText('No matches')).toBeInTheDocument();

    // Pressing Enter while "No matches" does NOT commit invalid text and does NOT submit form
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onChange).not.toHaveBeenCalled();
    expect(onSubmit).not.toHaveBeenCalled();

    // Blur / Escape resets input back to the last valid selected option
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(input).toHaveValue('College of Natural and Computational Sciences');
  });

  it('supports ArrowDown, ArrowUp, Enter, Escape, Tab, and proper ARIA combobox attributes', () => {
    const onChange = vi.fn();

    function Harness() {
      const [val, setVal] = useState('');
      return (
        <div>
          <Select
            id="dept-select"
            label="Department"
            placeholder="Choose department…"
            required
            error="Department is required"
            value={val}
            onChange={(e) => {
              setVal(e.target.value);
              onChange(e.target.value);
            }}
            options={[
              { value: 'cs', label: 'Computer Science' },
              { value: 'is', label: 'Information Science' },
              { value: 'math', label: 'Mathematics' },
            ]}
          />
          <button type="button">Next control</button>
        </div>
      );
    }

    render(<Harness />);
    const input = screen.getByRole('combobox', { name: /Department/i });
    expect(input).toHaveAttribute('aria-expanded', 'false');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-required', 'true');
    expect(screen.getByText('Department is required')).toBeInTheDocument();

    // Open with ArrowDown
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(input).toHaveAttribute('aria-expanded', 'true');
    expect(input.getAttribute('aria-activedescendant')).toBeTruthy();

    // Move down to Information Science (placeholder is index 0, cs=1, is=2)
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(onChange).toHaveBeenCalledWith('is');
    expect(input).toHaveValue('Information Science');
    expect(input).toHaveAttribute('aria-expanded', 'false');

    // Open again, type garbage, press Tab -> closes and restores valid label
    fireEvent.change(input, { target: { value: 'invalid-typed' } });
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    fireEvent.keyDown(input, { key: 'Tab' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(input).toHaveValue('Information Science');
  });

  it('respects disabled state and supports dependent cascading dropdowns', () => {
    const DEPTS = {
      c1: [{ value: 'd1', label: 'Information Science' }],
      c2: [{ value: 'd2', label: 'Law' }],
    };

    function Cascade() {
      const [college, setCollege] = useState('');
      const [dept, setDept] = useState('');
      return (
        <div>
          <Select
            id="c"
            label="College"
            value={college}
            onChange={(e) => {
              setCollege(e.target.value);
              setDept('');
            }}
            options={[
              { value: 'c1', label: 'CNCS' },
              { value: 'c2', label: 'School of Law' },
            ]}
          />
          <Select
            id="d"
            label="Department"
            disabled={!college}
            value={dept}
            onChange={(e) => setDept(e.target.value)}
            options={DEPTS[college] || []}
          />
        </div>
      );
    }

    render(<Cascade />);
    const collegeInput = screen.getByRole('combobox', { name: /College/i });
    const deptInput = screen.getByRole('combobox', { name: /Department/i });
    expect(deptInput).toBeDisabled();

    fireEvent.click(collegeInput);
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'CNCS' }));

    expect(deptInput).not.toBeDisabled();
    fireEvent.click(deptInput);
    fireEvent.click(
      within(screen.getByRole('listbox')).getByRole('option', { name: 'Information Science' })
    );
    expect(deptInput).toHaveValue('Information Science');
  });

  it('renders listbox in document.body portal inside a Dialog and closes dropdown on Escape without closing the Dialog', () => {
    const onClose = vi.fn();
    render(
      <Dialog open title="Create office" onClose={onClose}>
        <Select
          id="dlg-office"
          label="Office type"
          value=""
          onChange={vi.fn()}
          options={[{ value: 'LIB', label: 'Library Office' }]}
        />
      </Dialog>
    );

    const input = screen.getByRole('combobox', { name: /Office type/i });
    fireEvent.click(input);
    const listbox = screen.getByRole('listbox');
    expect(listbox.parentElement).toBe(document.body);

    // First Escape closes the dropdown, NOT the dialog
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });
});
