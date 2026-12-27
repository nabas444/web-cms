// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Dialog } from '../../src/design-system/components/Dialog.jsx';

describe('N7: Dialog assigns unique aria-labelledby IDs when multiple dialogs mount simultaneously', () => {
  it('generates distinct title element IDs for stacked dialogs so aria-labelledby never collides', () => {
    render(
      <>
        <Dialog open title="Edit Role Permissions" onClose={() => {}}>
          Primary modal content
        </Dialog>
        <Dialog open title="Confirm Changes" onClose={() => {}}>
          Confirmation modal content
        </Dialog>
      </>
    );

    const dialogs = screen.getAllByRole('dialog');
    expect(dialogs).toHaveLength(2);

    const id1 = dialogs[0].getAttribute('aria-labelledby');
    const id2 = dialogs[1].getAttribute('aria-labelledby');
    expect(id1).toBeTruthy();
    expect(id2).toBeTruthy();
    expect(id1).not.toBe(id2);

    expect(document.getElementById(id1)?.textContent).toBe('Edit Role Permissions');
    expect(document.getElementById(id2)?.textContent).toBe('Confirm Changes');
  });
});
