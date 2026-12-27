// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { InfoIcon } from '../../src/design-system/components/InfoIcon.jsx';

describe('InfoIcon', () => {
  it('opens on click and closes on Escape or outside click', () => {
    render(
      <div>
        <InfoIcon label="About routing" text="Changes apply to new submissions only." />
        <button type="button">Outside</button>
      </div>
    );

    const trigger = screen.getByRole('button', { name: 'About routing' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Changes apply to new submissions only.')).not.toBeInTheDocument();

    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Changes apply to new submissions only.')).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Changes apply to new submissions only.')).not.toBeInTheDocument();

    fireEvent.click(trigger);
    expect(screen.getByText('Changes apply to new submissions only.')).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole('button', { name: 'Outside' }));
    expect(screen.queryByText('Changes apply to new submissions only.')).not.toBeInTheDocument();
  });
});
