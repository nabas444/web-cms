// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Header } from '../src/app-shell/Header.jsx';
import { selectComboboxOption } from './helpers/selectOption.js';
import {
  apiRequest,
  getActingAssignmentId,
  setActingAssignmentId,
} from '../src/api/client.js';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k) => k }),
}));

const mockSwitchAssignment = vi.fn();

vi.mock('../src/auth/AuthContext.jsx', () => ({
  useAuth: () => ({
    user: {
      userId: 77,
      fullName: 'Dual Officer',
      email: 'dual@aau.edu.et',
      homePath: '/office',
      primaryRoleCode: 'ROLE_LIBRARY_OFFICER',
      actingRoleCode: 'ROLE_LIBRARY_OFFICER',
      actingAssignmentId: 502,
      college: { code: 'CNCS', name: 'CNCS' },
      office: { officeId: 11, title: 'CNCS Library', officeTypeCode: 'LIBRARY', scopeType: 'COLLEGE' },
      assignments: [
        {
          assignmentId: 501,
          roleCode: 'ROLE_CAMPUS_POLICE_OFFICER',
          roleTitle: 'Campus Police Officer',
          collegeCode: 'CNCS',
          officeId: 10,
          officeTitle: 'CNCS Campus Police',
        },
        {
          assignmentId: 502,
          roleCode: 'ROLE_LIBRARY_OFFICER',
          roleTitle: 'Library Officer',
          collegeCode: 'CNCS',
          officeId: 11,
          officeTitle: 'CNCS Library',
        },
      ],
    },
    switchAssignment: mockSwitchAssignment,
    signOut: vi.fn(),
  }),
}));

vi.mock('../src/hooks/useTheme.js', () => ({
  useTheme: () => ({ isDark: false, toggleTheme: vi.fn() }),
}));

vi.mock('../src/app-shell/LanguageSwitch.jsx', () => ({
  LanguageSwitch: () => null,
}));

vi.mock('../src/app-shell/NotificationPanel.jsx', () => ({
  NotificationPanel: () => null,
}));

vi.mock('../src/app-shell/ProfileMenu.jsx', () => ({
  ProfileMenu: () => null,
}));

describe('U3 — Header active-office switcher & X-Acting-Assignment header', () => {
  beforeEach(() => {
    mockSwitchAssignment.mockClear();
    setActingAssignmentId(null);
  });

  it('renders an office switcher select when an officer has multiple assignments and switches on change', () => {
    render(
      <MemoryRouter>
        <Header onToggleNav={() => {}} />
      </MemoryRouter>
    );

    const select = screen.getByLabelText(/Switch active office/i);
    expect(select).toBeTruthy();
    expect(select.value).toContain('Library');

    selectComboboxOption(select, '501');
    expect(mockSwitchAssignment).toHaveBeenCalledWith(501);
  });

  it('sends X-Acting-Assignment header on apiRequest when an acting assignment is selected', async () => {
    setActingAssignmentId(501);
    expect(getActingAssignmentId()).toBe(501);

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({ ok: true }),
    });

    try {
      await apiRequest('/office/tasks');
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const [, opts] = fetchSpy.mock.calls[0];
      expect(opts.headers['X-Acting-Assignment']).toBe('501');
    } finally {
      fetchSpy.mockRestore();
      setActingAssignmentId(null);
    }
  });
});
