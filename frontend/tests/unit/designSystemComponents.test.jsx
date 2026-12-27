// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { selectComboboxOption } from '../helpers/selectOption.js';
import {
  ChartCard,
  DataTable,
  KpiCard,
  KpiCardSkeleton,
  PageHeader,
  StatusBadge,
  StickyFormBar,
} from '../../src/design-system/components/index.js';

describe('Shared Design System Components (Group 1 follow-up)', () => {
  describe('StatusBadge', () => {
    it('renders visible label text and semantic tone classes for every status', () => {
      const { rerender } = render(<StatusBadge tone="success" label="Approved" />);
      const badge = screen.getByText('Approved');
      expect(badge.className).toContain('bg-status-success-bg');
      expect(badge.className).toContain('border-status-success-border');

      rerender(<StatusBadge tone="warning" label="Pending" />);
      expect(screen.getByText('Pending').className).toContain('bg-status-warning-bg');

      rerender(<StatusBadge tone="danger" label="Rejected" />);
      expect(screen.getByText('Rejected').className).toContain('bg-status-danger-bg');

      rerender(<StatusBadge tone="info" label="In Review" />);
      expect(screen.getByText('In Review').className).toContain('bg-status-info-bg');

      rerender(<StatusBadge tone="neutral" label="Archived" />);
      expect(screen.getByText('Archived').className).toContain('bg-status-neutral-bg');
    });
  });

  describe('KpiCard & KpiCardSkeleton', () => {
    it('renders loading skeleton without exposing metric text', () => {
      const { container } = render(<KpiCardSkeleton />);
      expect(container.querySelector('[aria-hidden="true"]')).toBeTruthy();
    });

    it('renders populated numeric KPI with trend badge, custom formatter, and string values', () => {
      const { rerender } = render(
        <KpiCard
          label="Completed Clearances"
          value={1240}
          trendPct={12.5}
          trendDirection="up"
          trendLabel="vs last month"
          accent="emerald"
          icon="FileCheck2"
        />
      );
      expect(screen.getByText('Completed Clearances')).toBeTruthy();
      expect(screen.getByText(/12\.5%/)).toBeTruthy();
      expect(screen.getByText('vs last month')).toBeTruthy();

      rerender(
        <KpiCard
          label="Avg. Clearance Time"
          value="24h"
          hint="Own college median"
          accent="sky"
          icon="Clock"
        />
      );
      expect(screen.getByText('24h')).toBeTruthy();
      expect(screen.getByText('Own college median')).toBeTruthy();

      // Long Amharic / Oromo label resilience check
      rerender(
        <KpiCard
          label="የተጠናቀቁ የክሊራንስ ጥያቄዎች እና የኮሌጅ ቢሮዎች አፈጻጸም"
          value={42}
          formatValue={(v) => String(v)}
        />
      );
      expect(
        screen.getByText('የተጠናቀቁ የክሊራንስ ጥያቄዎች እና የኮሌጅ ቢሮዎች አፈጻጸም')
      ).toBeTruthy();
    });
  });

  describe('ChartCard', () => {
    it('renders loading skeleton, empty state (disabling export), and populated state', () => {
      const onExport = vi.fn();
      const { rerender, container } = render(
        <ChartCard title="College Progress" isLoading onExport={onExport} />
      );
      expect(container.querySelector('.animate-pulse')).toBeTruthy();

      rerender(
        <ChartCard
          title="College Progress"
          isEmpty
          emptyTitle="No office metrics"
          emptyDescription="No offices active yet."
          onExport={onExport}
        />
      );
      expect(screen.getByText('No office metrics')).toBeTruthy();
      const disabledExport = screen.getByRole('button', { name: /Export College Progress CSV/i });
      expect(disabledExport.disabled).toBe(true);

      rerender(
        <ChartCard
          title="College Progress"
          subtitle="Own college only"
          badge={<span>+8% this week</span>}
          onExport={onExport}
        >
          <div data-testid="chart-body">SVG body</div>
        </ChartCard>
      );
      expect(screen.getByTestId('chart-body')).toBeTruthy();
      expect(screen.getByText('+8% this week')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: /Export College Progress CSV/i }));
      expect(onExport).toHaveBeenCalledTimes(1);
    });
  });

  describe('DataTable', () => {
    const columns = [
      { key: 'name', label: 'Office' },
      { key: 'pending', label: 'Pending' },
      { key: 'status', label: 'Status' },
    ];
    const sampleRows = [
      { id: 1, name: 'Department Office', pending: 4, status: 'ACTIVE' },
      { id: 2, name: 'Library Office', pending: 9, status: 'ACTIVE' },
      { id: 3, name: 'Financial Services', pending: 1, status: 'INACTIVE' },
      { id: 4, name: 'Student Services', pending: 2, status: 'ACTIVE' },
    ];

    it('renders loading, error with retry, and empty states', () => {
      const onRetry = vi.fn();
      const { rerender, container } = render(<DataTable columns={columns} rows={[]} loading />);
      expect(container.querySelectorAll('.animate-pulse').length).toBeGreaterThan(0);

      rerender(
        <DataTable columns={columns} rows={[]} error="Database unavailable" onRetry={onRetry} />
      );
      expect(screen.getByText('Database unavailable')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: /Try again/i }));
      expect(onRetry).toHaveBeenCalledTimes(1);

      rerender(
        <DataTable
          columns={columns}
          rows={[]}
          emptyTitle="No offices found"
          emptyDescription="Add an office to begin."
        />
      );
      expect(screen.getByText('No offices found')).toBeTruthy();
    });

    it('supports search, status filter, sorting, and pagination in populated state', () => {
      render(
        <DataTable
          columns={columns}
          rows={sampleRows}
          rowKey={(r) => r.id}
          searchable
          searchPlaceholder="Search office…"
          searchAriaLabel="Search offices"
          statusFilterKey="status"
          statusAriaLabel="Filter office status"
          statusOptions={[
            { value: 'ACTIVE', label: 'Active' },
            { value: 'INACTIVE', label: 'Inactive' },
          ]}
          sortable
          defaultSortKey="name"
          pageSize={2}
          mobileMode="scroll"
        />
      );

      // Page 1 shows first 2 alphabetically: Department Office, Financial Services
      expect(screen.getByText('Department Office')).toBeTruthy();
      expect(screen.getByText('Financial Services')).toBeTruthy();
      expect(screen.queryByText('Student Services')).toBeNull();

      // Navigate to Page 2
      fireEvent.click(screen.getByRole('button', { name: 'Next' }));
      expect(screen.getByText('Student Services')).toBeTruthy();

      // Filter by INACTIVE
      selectComboboxOption(screen.getByLabelText('Filter office status'), 'INACTIVE');
      expect(screen.getByText('Financial Services')).toBeTruthy();
      expect(screen.queryByText('Department Office')).toBeNull();

      // Search non-matching query triggers empty state with Clear button
      fireEvent.change(screen.getByLabelText('Search offices'), { target: { value: 'zzz' } });
      expect(screen.getByText('No items found')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: /Clear table filters/i }));
      expect(screen.getByText('Department Office')).toBeTruthy();
    });
  });

  describe('PageHeader & StickyFormBar', () => {
    it('renders breadcrumb links, status pills, and sticky save/cancel actions', () => {
      const onCancel = vi.fn();
      render(
        <MemoryRouter>
          <PageHeader
            title="College Console"
            breadcrumbs={[{ label: 'Home', to: '/college' }, { label: 'Console' }]}
            subtitle="Scoped to CNCS only."
            statusPills={<StatusBadge tone="info" label="Arat Kilo Campus" />}
          />
          <StickyFormBar dirty onCancel={onCancel} saveLabel="Save settings" cancelLabel="Discard" />
        </MemoryRouter>
      );

      expect(screen.getByRole('heading', { name: 'College Console' })).toBeTruthy();
      expect(screen.getByText('Arat Kilo Campus')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
      expect(onCancel).toHaveBeenCalledTimes(1);
    });
  });
});
