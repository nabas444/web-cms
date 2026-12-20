import { describe, expect, it, vi } from 'vitest';
import {
  ADDIS_ABABA_TZ,
  computeTrend,
  parseDashboardDateRange,
} from '../../src/utils/dateRange.js';
import { getAdminDashboard, getAdminClearanceSummary } from '../../src/modules/admin/service.js';
import { getCollegeDashboard, listCollegeRequests } from '../../src/modules/college/service.js';
import { getOfficeDashboardData } from '../../src/modules/office/service.js';
import { findOfficeTaskQueue } from '../../src/modules/office/repo.js';
import { ROLE_CODE } from '../../src/config/constants.js';

// Fixed reference instant: 2026-12-20 12:00:00 UTC (= 2026-12-20 15:00:00 EAT)
const FIXED_NOW = new Date('2026-12-20T12:00:00.000Z');

describe('Fix 2: Africa/Addis_Ababa Date-Range Validation & Trend Math', () => {
  it('computes exact UTC half-open boundaries for 7d, 30d, and custom ranges in Africa/Addis_Ababa', () => {
    const r7 = parseDashboardDateRange({ dateRange: '7d' }, { now: FIXED_NOW });
    expect(r7.timezone).toBe(ADDIS_ABABA_TZ);
    expect(r7.days).toBe(7);
    expect(r7.fromDate).toBe('2026-12-14');
    expect(r7.toDate).toBe('2026-12-20');
    expect(r7.fromSql).toBe('2026-12-13 21:00:00'); // Dec 14 00:00 EAT = Dec 13 21:00 UTC
    expect(r7.toSql).toBe('2026-12-20 12:00:00'); // Clamped to FIXED_NOW
    expect(r7.trendLabel).toBe('vs previous 7 days');

    const r30 = parseDashboardDateRange({ dateRange: '30d' }, { now: FIXED_NOW });
    expect(r30.days).toBe(30);
    expect(r30.fromDate).toBe('2026-11-21');
    expect(r30.toDate).toBe('2026-12-20');
    expect(r30.fromUtc.getTime()).toBeLessThan(r7.fromUtc.getTime());
    expect(r30.trendLabel).toBe('vs previous 30 days');

    const custom = parseDashboardDateRange(
      { dateRange: 'custom', from: '2026-12-01', to: '2026-12-10' },
      { now: FIXED_NOW }
    );
    expect(custom.days).toBe(10);
    expect(custom.fromSql).toBe('2026-11-30 21:00:00');
    expect(custom.toSql).toBe('2026-12-10 21:00:00');
    expect(custom.prevFromSql).toBe('2026-11-20 21:00:00');
    expect(custom.prevToSql).toBe('2026-11-30 21:00:00');
    expect(custom.isFullyFuture).toBe(false);
  });

  it('rejects malformed dates, invalid calendar dates, from > to, and ranges > 366 days with HTTP 400', () => {
    const invalidInputs = [
      { dateRange: 'bogus' },
      { dateRange: 'custom', from: '12/01/2026', to: '2026-12-10' },
      { dateRange: 'custom', from: '2026-02-30', to: '2026-03-05' },
      { dateRange: 'custom', from: '2026-12-15', to: '2026-12-10' },
      { dateRange: 'custom', from: '2025-01-01', to: '2026-12-20' },
      { dateRange: 'custom', from: '2026-12-01' },
    ];
    for (const q of invalidInputs) {
      let caught = null;
      try {
        parseDashboardDateRange(q, { now: FIXED_NOW });
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeTruthy();
      expect(caught.status).toBe(400);
    }
  });

  it('marks fully-future ranges and clamps partly-future ranges to now', () => {
    const future = parseDashboardDateRange(
      { dateRange: 'custom', from: '2027-01-01', to: '2027-01-31' },
      { now: FIXED_NOW }
    );
    expect(future.isFullyFuture).toBe(true);
    expect(future.fromSql).toBe(future.toSql);

    const partial = parseDashboardDateRange(
      { dateRange: 'custom', from: '2026-12-15', to: '2026-12-28' },
      { now: FIXED_NOW }
    );
    expect(partial.isFullyFuture).toBe(false);
    expect(partial.isPartiallyFuture).toBe(true);
    expect(partial.toSql).toBe('2026-12-20 12:00:00');
  });

  it('computes trends without Infinity or NaN when previous period is 0', () => {
    expect(computeTrend(5, 0, 'vs previous 7 days')).toMatchObject({
      trendPct: null,
      trendState: 'new',
      trendDirection: 'up',
      trendLabel: 'vs previous 7 days',
    });
    expect(computeTrend(0, 0, 'vs previous 7 days')).toMatchObject({
      trendPct: null,
      trendState: 'flat',
      trendDirection: 'flat',
    });
    expect(computeTrend(12, 10, 'vs previous 30 days')).toMatchObject({
      trendPct: 20,
      trendDirection: 'up',
      trendState: 'up',
    });
    expect(computeTrend(8, 10, 'vs previous 30 days')).toMatchObject({
      trendPct: 20,
      trendDirection: 'down',
      trendState: 'down',
    });
  });
});

/**
 * Deterministic in-memory SQL store for verifying Fix 2 dashboard mathematical invariants
 * (7d <= 30d <= all-time, adjacent custom ranges add up, future = 0, strict role scoping).
 */
function createAnalyticsMockDb() {
  const colleges = [
    { college_id: 1, code: 'CNCS', name_en: 'Natural Sciences', campus: 'Arat Kilo', status: 'ACTIVE' },
    { college_id: 2, code: 'CSS', name_en: 'Social Sciences', campus: '6 Kilo', status: 'ACTIVE' },
  ];
  const requests = [
    // Inside 7d (Dec 14–20)
    { id: 1, college_id: 1, status: 'COMPLETED', form: 'UNDERGRADUATE', submitted_at: '2026-12-16 09:00:00', completed_at: '2026-12-17 10:00:00' },
    { id: 2, college_id: 1, status: 'IN_REVIEW', form: 'EVENING', submitted_at: '2026-12-18 09:00:00', completed_at: null },
    // Inside 30d (Nov 21–Dec 13), outside 7d
    { id: 3, college_id: 1, status: 'COMPLETED', form: 'GRADUATE', submitted_at: '2026-12-02 09:00:00', completed_at: '2026-12-05 10:00:00' },
    { id: 4, college_id: 2, status: 'COMPLETED', form: 'UNDERGRADUATE', submitted_at: '2026-11-25 09:00:00', completed_at: '2026-11-28 10:00:00' },
    // Older than 30d (all-time only)
    { id: 5, college_id: 2, status: 'COMPLETED', form: 'LOST_ID', submitted_at: '2026-10-05 09:00:00', completed_at: '2026-10-10 10:00:00' },
  ];

  const inWin = (ts, from, to) => Boolean(ts) && (!from || (ts >= from && ts < to));

  return {
    queries: [],
    async query(sql, params = []) {
      const s = sql.replace(/\s+/g, ' ').trim();
      this.queries.push({ sql: s, params });

      if (s.includes('FROM system_configuration')) return [[{ value_json: { value: '2026-12-23' } }]];
      if (s.includes('FROM announcement a')) return [[]];
      if (s.startsWith('SELECT college_id, code, name_en, campus FROM college WHERE status')) {
        return [colleges];
      }
      if (s.includes('SUM(c.status = \'ACTIVE\') AS active FROM college')) {
        return [[{ total: colleges.length, active: colleges.length }]];
      }
      if (s.includes('FROM knowledge_document_version')) return [[{ indexed_docs: 2 }]];
      if (s.includes('FROM user_account WHERE status')) return [[{ total_users: 20 }]];
      if (s.includes("role_code <> 'ROLE_STUDENT'")) return [[{ staff_cnt: 12 }]];
      if (s.includes("SUM(cr.status = 'IN_REVIEW') AS in_review")) {
        return [[{ total: requests.length, in_review: 1, returned: 0 }]];
      }
      if (s.includes('SELECT COUNT(*) AS completed_cnt FROM clearance_request cr')) {
        const hasRange = s.includes('cr.completed_at >= ?');
        const from = hasRange ? params[0] : null;
        const to = hasRange ? params[1] : null;
        const cnt = requests.filter((r) => r.status === 'COMPLETED' && inWin(r.completed_at, from, to)).length;
        return [[{ completed_cnt: cnt }]];
      }
      if (s.includes('SELECT COUNT(*) AS submitted_cnt FROM clearance_request cr')) {
        const hasRange = s.includes('cr.submitted_at >= ?');
        const from = hasRange ? params[0] : null;
        const to = hasRange ? params[1] : null;
        const cnt = requests.filter((r) => inWin(r.submitted_at, from, to)).length;
        return [[{ submitted_cnt: cnt }]];
      }
      if (s.includes('HAVING submitted_cnt > 0 OR completed_cnt > 0')) return [[]];
      if (s.includes('FROM clearance_request cr JOIN college c ON c.college_id = cr.college_id JOIN form_type')) return [[]];
      if (s.includes('FROM chat_usage_log')) return [[{ cnt: 0 }]];
      if (s.includes("DATE_FORMAT(DATE_ADD(cr.submitted_at")) return [[]];
      return [[]];
    },
  };
}

describe('Fix 2: Dashboard Mathematical Invariants & Role Scoping', () => {
  it('enforces 7d <= 30d <= all-time, adjacent custom ranges add up, and future range = 0', async () => {
    const db = createAnalyticsMockDb();

    const d7 = await getAdminDashboard({ dateRange: '7d' }, { db, now: FIXED_NOW });
    const d30 = await getAdminDashboard({ dateRange: '30d' }, { db, now: FIXED_NOW });
    const dAll = await getAdminDashboard({ dateRange: 'all' }, { db, now: FIXED_NOW });
    const dFuture = await getAdminDashboard(
      { dateRange: 'custom', from: '2027-05-01', to: '2027-05-31' },
      { db, now: FIXED_NOW }
    );

    // 7d <= 30d <= all-time
    expect(d7.aggregates.requestsCompleted).toBe(1);
    expect(d30.aggregates.requestsCompleted).toBe(3);
    expect(dAll.aggregates.requestsCompleted).toBe(4);
    expect(d7.aggregates.requestsCompleted).toBeLessThanOrEqual(d30.aggregates.requestsCompleted);
    expect(d30.aggregates.requestsCompleted).toBeLessThanOrEqual(dAll.aggregates.requestsCompleted);

    // Adjacent non-overlapping ranges add up to the combined range
    const partA = await getAdminDashboard(
      { dateRange: 'custom', from: '2026-11-21', to: '2026-12-09' },
      { db, now: FIXED_NOW }
    );
    const partB = await getAdminDashboard(
      { dateRange: 'custom', from: '2026-12-10', to: '2026-12-20' },
      { db, now: FIXED_NOW }
    );
    const combined = await getAdminDashboard(
      { dateRange: 'custom', from: '2026-11-21', to: '2026-12-20' },
      { db, now: FIXED_NOW }
    );
    expect(partA.aggregates.requestsCompleted + partB.aggregates.requestsCompleted).toBe(
      combined.aggregates.requestsCompleted
    );

    // Future range returns strict zeros & empty series
    expect(dFuture.aggregates.requestsCompleted).toBe(0);
    expect(dFuture.aggregates.requestsSubmitted).toBe(0);
    expect(dFuture.topColleges).toEqual([]);
    expect(dFuture.usageSeries).toEqual([]);
    expect(dFuture.approvalSplit).toEqual([]);

    // Active Admins & Officers excludes students (12 vs 20 total active users)
    expect(d30.aggregates.activeAdminsAndOfficers).toBe(12);
    expect(d30.filterOptions.campuses).toEqual(['6 Kilo', 'Arat Kilo']);
  });

  it('scopes College Admin dashboard strictly to caller college_id in SQL', async () => {
    const queries = [];
    const mockDb = {
      query: vi.fn(async (sql, params = []) => {
        queries.push({ sql, params });
        if (sql.includes('FROM college WHERE college_id = ?')) {
          return [[{ college_id: 2, code: 'CSS', name_en: 'Social Sciences', campus: '6 Kilo' }]];
        }
        return [[]];
      }),
    };

    const res = await getCollegeDashboard(
      { primaryAssignment: { college_id: 2, role_code: ROLE_CODE.COLLEGE_ADMIN } },
      { dateRange: '7d' },
      { db: mockDb, now: FIXED_NOW }
    );

    expect(res.college.collegeId).toBe(2);
    // Every request/record/office query must bind collegeId = 2
    const dataQueries = queries.filter(
      (q) => q.sql.includes('clearance_request') || q.sql.includes('college_record') || q.sql.includes('FROM office')
    );
    expect(dataQueries.length).toBeGreaterThan(0);
    for (const q of dataQueries) {
      expect(q.params).toContain(2);
    }
  });

  it('scopes Officer dashboard strictly to caller office_id in SQL and returns zeros for future ranges', async () => {
    const queries = [];
    const mockDb = {
      query: vi.fn(async (sql, params = []) => {
        queries.push({ sql, params });
        if (sql.includes('COUNT(*) AS total')) return [[{ total: 0 }]];
        return [[]];
      }),
    };

    const res = await getOfficeDashboardData(
      {
        primaryAssignment: {
          office_id: 9,
          office_title: 'CNCS Library',
          office_type_code: 'LIBRARY',
          office_scope_type: 'COLLEGE',
          college_id: 1,
        },
      },
      { dateRange: 'custom', from: '2027-04-01', to: '2027-04-15' },
      { db: mockDb, now: FIXED_NOW }
    );

    expect(res.office.officeId).toBe(9);
    expect(res.counts.decided).toBe(0);
    expect(res.workloadSeries).toEqual([]);
    const officeQueries = queries.filter((q) => q.sql.includes('office_id = ?'));
    expect(officeQueries.length).toBeGreaterThan(0);
    for (const q of officeQueries) {
      expect(q.params).toContain(9);
    }
  });

  it('Fix 3: ignores URL collegeId/officeId tampering and applies Addis Ababa dateRange consistently on destination lists', async () => {
    // 1. College Admin listCollegeRequests ignores tampered query.collegeId=999 and uses session college_id=2
    const collegeQueries = [];
    const mockCollegeDb = {
      query: vi.fn(async (sql, params = []) => {
        collegeQueries.push({ sql, params });
        if (sql.includes('COUNT(*) AS total')) return [[{ total: 0 }]];
        return [[]];
      }),
    };
    await listCollegeRequests(
      { primaryAssignment: { college_id: 2, role_code: ROLE_CODE.COLLEGE_ADMIN } },
      { tab: 'COMPLETED', collegeId: 999, dateRange: 'custom', from: '2026-12-01', to: '2026-12-10' },
      { db: mockCollegeDb }
    );
    expect(collegeQueries.length).toBeGreaterThan(0);
    for (const q of collegeQueries) {
      expect(q.params[0]).toBe(2);
      expect(q.params).not.toContain(999);
      expect(q.sql).toContain('cr.completed_at >= ? AND cr.completed_at < ?');
      expect(q.params).toContain('2026-11-30 21:00:00');
      expect(q.params).toContain('2026-12-10 21:00:00');
    }

    // 2. Officer findOfficeTaskQueue strictly binds officeId=9 and filters decided_at for DECIDED tab
    const officeQueries = [];
    const mockOfficeDb = {
      query: vi.fn(async (sql, params = []) => {
        officeQueries.push({ sql, params });
        if (sql.includes('COUNT(*) AS total')) return [[{ total: 0 }]];
        return [[]];
      }),
    };
    const range = parseDashboardDateRange(
      { dateRange: 'custom', from: '2026-12-01', to: '2026-12-10' },
      { now: FIXED_NOW }
    );
    await findOfficeTaskQueue(9, { tab: 'DECIDED', dateRange: range, offset: 0, limit: 20 }, mockOfficeDb);
    expect(officeQueries.length).toBeGreaterThan(0);
    for (const q of officeQueries) {
      expect(q.params[0]).toBe(9);
      expect(q.sql).toContain('ct.decided_at >= ? AND ct.decided_at < ?');
    }
  });

  it('Fix 3: getAdminClearanceSummary returns aggregate-only counts by college, form type, and month using Addis Ababa bounds', async () => {
    const queries = [];
    const mockDb = {
      query: vi.fn(async (sql, params = []) => {
        queries.push({ sql, params });
        if (sql.includes('FROM college') && sql.includes("WHERE status = 'ACTIVE'")) {
          return [[{ college_id: 1, code: 'CNCS', name_en: 'Natural Sciences', campus: 'Arat Kilo' }]];
        }
        if (sql.includes('SELECT COUNT(*) AS completed_cnt')) {
          return [[{ completed_cnt: 3 }]];
        }
        if (sql.includes('GROUP BY c.college_id')) {
          return [[{ college_id: 1, code: 'CNCS', name_en: 'Natural Sciences', campus: 'Arat Kilo', completed_cnt: 3 }]];
        }
        if (sql.includes('GROUP BY ft.form_type_id')) {
          return [[{ form_type_id: 1, type_code: 'UNDERGRADUATE', official_form_no: 'CWR/01/2015', name_en: 'Undergraduate', completed_cnt: 3 }]];
        }
        if (sql.includes('GROUP BY month_key')) {
          return [[{ month_key: '2026-12', completed_cnt: 3 }]];
        }
        return [[]];
      }),
    };

    const res = await getAdminClearanceSummary(
      { dateRange: 'custom', from: '2026-12-01', to: '2026-12-10', campus: 'Arat Kilo', collegeId: '1' },
      { db: mockDb, now: FIXED_NOW }
    );

    expect(res.totalCompleted).toBe(3);
    expect(res.byCollege).toEqual([
      { collegeId: 1, code: 'CNCS', name: 'Natural Sciences', campus: 'Arat Kilo', completedCount: 3, sharePct: 100 },
    ]);
    expect(res.byFormType[0].completedCount).toBe(3);
    expect(res.byMonth).toEqual([{ month: '2026-12', label: 'Dec 2026', completedCount: 3 }]);

    // Verify Addis Ababa UTC bounds + campus + collegeId parameterised SQL
    const totalQuery = queries.find((q) => q.sql.includes('SELECT COUNT(*) AS completed_cnt'));
    expect(totalQuery.params).toContain('2026-11-30 21:00:00');
    expect(totalQuery.params).toContain('2026-12-10 21:00:00');
    expect(totalQuery.params).toContain('Arat Kilo');
    expect(totalQuery.params).toContain(1);

    // Future range returns clean zeros without querying clearance_request
    const futureRes = await getAdminClearanceSummary(
      { dateRange: 'custom', from: '2027-04-01', to: '2027-04-10' },
      { db: mockDb, now: FIXED_NOW }
    );
    expect(futureRes.totalCompleted).toBe(0);
    expect(futureRes.byCollege).toEqual([]);
    expect(futureRes.byFormType).toEqual([]);
    expect(futureRes.byMonth).toEqual([]);
  });
});
