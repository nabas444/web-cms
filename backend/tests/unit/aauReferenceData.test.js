import { describe, expect, it } from 'vitest';
import {
  ACADEMIC_STATUSES,
  ACADEMIC_TERM_CATEGORIES,
  ADMISSION_PATHWAYS,
  DELIVERY_MODALITIES,
  PROGRAM_ARRANGEMENTS,
  QUALIFICATION_TYPES,
  SOURCE_REGISTER,
  STUDENT_POPULATIONS,
  STUDY_LEVELS,
  STUDY_SCHEDULES,
} from '../../src/seed/aauClassifications.js';
import { loadAauReferenceCatalog } from '../../src/seed/aauReferenceData.js';

describe('AAU Verified Reference Data & Classification Integrity', () => {
  it('separates academic dimensions cleanly without collapsing levels, schedules, or populations into modalities', () => {
    const levelCodes = STUDY_LEVELS.map((r) => r.code);
    const modCodes = DELIVERY_MODALITIES.map((r) => r.code);
    const schedCodes = STUDY_SCHEDULES.map((r) => r.code);
    const termCodes = ACADEMIC_TERM_CATEGORIES.map((r) => r.code);
    const popCodes = STUDENT_POPULATIONS.map((r) => r.code);
    const arrCodes = PROGRAM_ARRANGEMENTS.map((r) => r.code);
    const pathCodes = ADMISSION_PATHWAYS.map((r) => r.code);
    const qualCodes = QUALIFICATION_TYPES.map((r) => r.code);
    const statusCodes = ACADEMIC_STATUSES.map((r) => r.code);

    // Study levels are NOT delivery modalities
    expect(levelCodes).toEqual(['UNDERGRADUATE', 'GRADUATE']);
    expect(modCodes).not.toContain('UNDERGRADUATE');
    expect(modCodes).not.toContain('GRADUATE');

    // Core delivery modes preserved distinctly (Distance != Online/e-Learning)
    expect(modCodes).toEqual(
      expect.arrayContaining(['REGULAR', 'EXTENSION', 'DISTANCE', 'ONLINE_ELEARNING', 'CONTINUING_EDUCATION'])
    );

    // Evening & Weekend live in Study Schedules
    expect(schedCodes).toEqual(expect.arrayContaining(['DAYTIME', 'EVENING', 'WEEKEND', 'EVENING_WEEKEND']));

    // Summer-In-Service distinct from Kiremt summer term and annual clinical calendar
    expect(termCodes).toEqual(
      expect.arrayContaining(['REGULAR_SEMESTER', 'SUMMER_IN_SERVICE', 'KIREMT_SUMMER_TERM', 'ANNUAL_CLINICAL', 'MODULAR_ECTS'])
    );

    // International is a student population, not a delivery modality
    expect(popCodes).toContain('INTERNATIONAL');
    expect(modCodes).not.toContain('INTERNATIONAL');

    // Double/Joint degree live in Program Arrangements
    expect(arrCodes).toEqual(expect.arrayContaining(['DOUBLE_DEGREE', 'JOINT_DEGREE', 'DOUBLE_MAJOR']));

    // Admission pathways include Special Admission & Concurrent Honors
    expect(pathCodes).toEqual(expect.arrayContaining(['STANDARD', 'SPECIAL_ADMISSION', 'CONCURRENT_HONORS']));

    // Qualifications include Bachelor's, Master's, PhD, Diploma, PGDT, Specialty, Subspecialty
    expect(qualCodes).toEqual(
      expect.arrayContaining([
        'BACHELORS',
        'MASTERS',
        'PHD',
        'DIPLOMA',
        'POSTGRADUATE_DIPLOMA',
        'SPECIALTY_CERTIFICATE',
        'SUBSPECIALTY_CERTIFICATE',
      ])
    );

    expect(statusCodes).toEqual(expect.arrayContaining(['ACTIVE', 'GRADUATED', 'WITHDRAWN', 'DROPPED', 'LEFT']));

    // SRC09 academic thesis is flagged RESEARCH_LEAD, never official policy
    const src09 = SOURCE_REGISTER.find((s) => s.sourceCode === 'SRC09');
    expect(src09?.verificationStatus).toBe('RESEARCH_LEAD');
  });

  it('contains verified AAU hierarchy, deduplicated programs, and multi-modality offerings', () => {
    const catalog = loadAauReferenceCatalog();
    const topCodes = new Set(catalog.topLevelUnits.map((u) => u.code));

    // All 7 official 2024 Colleges + autonomous School of Law + Institutes
    for (const code of ['CBE', 'CELS', 'CHS', 'CNCS', 'CSSAH', 'CTBE', 'CVMA', 'LAW', 'ALIPB', 'IOB', 'IES', 'IGSSA']) {
      expect(topCodes.has(code)).toBe(true);
    }

    const law = catalog.topLevelUnits.find((u) => u.code === 'LAW');
    expect(law.unitType).toBe('SCHOOL');
    const igssa = catalog.topLevelUnits.find((u) => u.code === 'IGSSA');
    expect(igssa.unitType).toBe('INSTITUTE');

    // Every constituent school references a valid parent college
    expect(catalog.schools.length).toBeGreaterThanOrEqual(20);
    for (const s of catalog.schools) {
      expect(topCodes.has(s.collegeCode)).toBe(true);
    }

    // Every department references a valid parent college
    expect(catalog.departments.length).toBeGreaterThanOrEqual(90);
    for (const d of catalog.departments) {
      expect(topCodes.has(d.collegeCode)).toBe(true);
    }

    // Programs are deduplicated by (collegeCode, level, normalized name) and include multi-modality offerings
    expect(catalog.programs.length).toBeGreaterThan(1000);
    const multiModal = catalog.programs.filter((p) => p.offerings.length > 1);
    expect(multiModal.length).toBeGreaterThan(200);

    // PGDT classification anomaly is explicitly preserved as PARTIALLY_VERIFIED
    const pgdtRows = catalog.programs.filter((p) => p.qualificationCode === 'POSTGRADUATE_DIPLOMA');
    expect(pgdtRows.length).toBeGreaterThan(0);
    expect(pgdtRows.some((p) => p.verificationStatus === 'PARTIALLY_VERIFIED')).toBe(true);
  });
});
