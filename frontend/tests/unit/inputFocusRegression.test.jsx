// @vitest-environment jsdom
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  DataTable,
  Dialog,
  Drawer,
  Field,
  SearchInput,
  Textarea,
} from '../../src/design-system/components/index.js';

function ControlledFieldHarness() {
  const [val, setVal] = useState('');
  return (
    <Field
      id="test-field"
      label="Full name"
      value={val}
      onChange={(e) => setVal(e.target.value)}
    />
  );
}

function ControlledSearchHarness() {
  const [val, setVal] = useState('');
  return <SearchInput id="test-search" label="Search directory" value={val} onChange={setVal} />;
}

function DialogInlineOnCloseHarness() {
  const [open, setOpen] = useState(true);
  const [name, setName] = useState('');
  const [reason, setReason] = useState('');
  return (
    <Dialog open={open} title="Register item" onClose={() => setOpen(false)}>
      <Field
        id="dlg-name"
        label="Item name"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <Textarea
        id="dlg-reason"
        label="Reason"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
      />
    </Dialog>
  );
}

function DrawerInlineOnCloseHarness() {
  const [open, setOpen] = useState(true);
  const [note, setNote] = useState('');
  return (
    <Drawer open={open} title="Inspector" onClose={() => setOpen(false)}>
      <Field
        id="drw-note"
        label="Audit note"
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
    </Drawer>
  );
}

async function typeCharByCharAndAssertFocus(user, input, text) {
  await user.click(input);
  expect(document.activeElement).toBe(input);

  let expected = input.value;
  for (const ch of text) {
    await user.keyboard(ch);
    expected += ch;
    expect(document.activeElement).toBe(input);
    expect(input.isConnected).toBe(true);
    expect(input.value).toBe(expected);
  }
}

describe('Input focus stability regression suite', () => {
  afterEach(() => {
    cleanup();
  });

  it('keeps focus and same DOM node after every keystroke, fast typing, and pasting in shared Field', async () => {
    const user = userEvent.setup({ delay: null });
    render(<ControlledFieldHarness />);
    const input = screen.getByLabelText('Full name');

    await typeCharByCharAndAssertFocus(user, input, 'Abebe Bekele');
    await user.clear(input);
    await user.type(input, 'FastTypedString123');
    expect(input.value).toBe('FastTypedString123');
    expect(document.activeElement).toBe(input);

    await user.clear(input);
    await user.paste('Pasted University Name');
    expect(input.value).toBe('Pasted University Name');
    expect(document.activeElement).toBe(input);
  });

  it('keeps focus and same DOM node in SearchInput across multi-char typing and paste', async () => {
    const user = userEvent.setup({ delay: null });
    render(<ControlledSearchHarness />);
    const input = screen.getByLabelText('Search directory');

    await typeCharByCharAndAssertFocus(user, input, 'CNCS');
    await user.paste(' Arat Kilo');
    expect(input.value).toBe('CNCS Arat Kilo');
    expect(document.activeElement).toBe(input);
  });

  it('keeps focus in DataTable search input while rows filter on every keystroke', async () => {
    const user = userEvent.setup({ delay: null });
    const rows = [
      { id: 1, name: 'Computer Science', code: 'CS' },
      { id: 2, name: 'Mathematics', code: 'MATH' },
      { id: 3, name: 'Physics', code: 'PHYS' },
    ];
    render(
      <DataTable
        columns={[
          { key: 'code', label: 'Code' },
          { key: 'name', label: 'Department' },
        ]}
        rows={rows}
        rowKey={(r) => r.id}
        searchable
        searchAriaLabel="Search departments"
        searchKeys={['code', 'name']}
      />
    );
    const input = screen.getByLabelText('Search departments');
    await typeCharByCharAndAssertFocus(user, input, 'Computer');
    expect(screen.getAllByText('Computer Science').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('Physics')).toBeNull();
  });

  it('does NOT steal focus back to Close button when typing or pasting inside Dialog with inline onClose', async () => {
    const user = userEvent.setup({ delay: null });
    render(<DialogInlineOnCloseHarness />);

    const nameInput = screen.getByLabelText('Item name');
    await typeCharByCharAndAssertFocus(user, nameInput, 'Addis Ababa');

    // Paste & Ethiopic text inside Dialog Field
    await user.paste(' አዲስ አበባ');
    expect(nameInput.value).toBe('Addis Ababa አዲስ አበባ');
    expect(document.activeElement).toBe(nameInput);

    // Multi-character typing inside Textarea inside Dialog
    const reasonArea = screen.getByLabelText('Reason');
    await typeCharByCharAndAssertFocus(user, reasonArea, 'Official update');
    expect(reasonArea.value).toBe('Official update');
    expect(document.activeElement).toBe(reasonArea);
  });

  it('does NOT steal focus when typing inside Drawer with inline onClose', async () => {
    const user = userEvent.setup({ delay: null });
    render(<DrawerInlineOnCloseHarness />);

    const noteInput = screen.getByLabelText('Audit note');
    await typeCharByCharAndAssertFocus(user, noteInput, 'Reviewed ok');
    expect(noteInput.value).toBe('Reviewed ok');
    expect(document.activeElement).toBe(noteInput);
  });
});
