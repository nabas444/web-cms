import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createCollege, listColleges } from '../api/endpoints/admin.js';
import {
  bulkChangeAcademicStatus,
  changeCollegeStatus,
  changeDepartmentStatus,
  changeProgramStatus,
  createDepartmentEntity,
  createProgramEntity,
  getAcademicDetail,
  getAcademicOverview,
  getAcademicTree,
  listAcademicColleges,
  listAcademicDepartments,
  listAcademicModalities,
  listAcademicPrograms,
  updateCollegeEntity,
  updateDepartmentEntity,
  updateProgramEntity,
} from '../api/endpoints/academicStructure.js';

export const ACADEMIC_KEYS = {
  all: ['admin-academic-structure'],
  overview: ['admin-academic-structure', 'overview'],
  colleges: (params) => ['admin-academic-structure', 'colleges', params],
  departments: (params) => ['admin-academic-structure', 'departments', params],
  programs: (params) => ['admin-academic-structure', 'programs', params],
  modalities: ['admin-academic-structure', 'modalities'],
  tree: (params) => ['admin-academic-structure', 'tree', params],
  detail: (entityType, entityId) => ['admin-academic-structure', 'detail', entityType, entityId],
};

/**
 * Typed service/hook layer for System Admin Academic Structure (/admin/academic-structure).
 */
export function useAcademicStructure({
  viewMode = 'table',
  activeTab = 'colleges',
  collegeQuery = {},
  departmentQuery = {},
  programQuery = {},
  treeQuery = {},
  selectedEntity = null,
} = {}) {
  const qc = useQueryClient();

  function invalidateAll() {
    qc.invalidateQueries({ queryKey: ACADEMIC_KEYS.all });
    qc.invalidateQueries({ queryKey: ['admin-colleges'] });
    qc.invalidateQueries({ queryKey: ['admin-user-lookups'] });
    qc.invalidateQueries({ queryKey: ['admin-office-lookups'] });
  }

  const overview = useQuery({
    queryKey: ACADEMIC_KEYS.overview,
    queryFn: getAcademicOverview,
  });

  // Compact list of colleges for dropdown selectors (Departments / Programs filters & dialogs)
  const collegeOptionsQuery = useQuery({
    queryKey: ['admin-colleges'],
    queryFn: listColleges,
  });

  const colleges = useQuery({
    queryKey: ACADEMIC_KEYS.colleges(collegeQuery),
    queryFn: () => listAcademicColleges(collegeQuery),
    enabled: viewMode === 'table' && activeTab === 'colleges',
  });

  const departments = useQuery({
    queryKey: ACADEMIC_KEYS.departments(departmentQuery),
    queryFn: () => listAcademicDepartments(departmentQuery),
    enabled: viewMode === 'table' && activeTab === 'departments',
  });

  const programs = useQuery({
    queryKey: ACADEMIC_KEYS.programs(programQuery),
    queryFn: () => listAcademicPrograms(programQuery),
    enabled: viewMode === 'table' && activeTab === 'programs',
  });

  const modalities = useQuery({
    queryKey: ACADEMIC_KEYS.modalities,
    queryFn: () => listAcademicModalities(),
    enabled: viewMode === 'table' && activeTab === 'modalities',
  });

  const tree = useQuery({
    queryKey: ACADEMIC_KEYS.tree(treeQuery),
    queryFn: () => getAcademicTree(treeQuery),
    enabled: viewMode === 'tree',
  });

  const detail = useQuery({
    queryKey: ACADEMIC_KEYS.detail(selectedEntity?.entityType, selectedEntity?.id),
    queryFn: () => getAcademicDetail(selectedEntity.entityType, selectedEntity.id),
    enabled: Boolean(selectedEntity?.entityType && selectedEntity?.id),
  });

  const createCollegeMut = useMutation({
    mutationFn: (payload) => createCollege(payload),
    onSuccess: invalidateAll,
  });

  const updateCollegeMut = useMutation({
    mutationFn: ({ collegeId, payload }) => updateCollegeEntity(collegeId, payload),
    onSuccess: invalidateAll,
  });

  const statusCollegeMut = useMutation({
    mutationFn: ({ collegeId, payload }) => changeCollegeStatus(collegeId, payload),
    onSuccess: invalidateAll,
  });

  const createDepartmentMut = useMutation({
    mutationFn: (payload) => createDepartmentEntity(payload),
    onSuccess: invalidateAll,
  });

  const updateDepartmentMut = useMutation({
    mutationFn: ({ departmentId, payload }) => updateDepartmentEntity(departmentId, payload),
    onSuccess: invalidateAll,
  });

  const statusDepartmentMut = useMutation({
    mutationFn: ({ departmentId, payload }) => changeDepartmentStatus(departmentId, payload),
    onSuccess: invalidateAll,
  });

  const createProgramMut = useMutation({
    mutationFn: (payload) => createProgramEntity(payload),
    onSuccess: invalidateAll,
  });

  const updateProgramMut = useMutation({
    mutationFn: ({ programId, payload }) => updateProgramEntity(programId, payload),
    onSuccess: invalidateAll,
  });

  const statusProgramMut = useMutation({
    mutationFn: ({ programId, payload }) => changeProgramStatus(programId, payload),
    onSuccess: invalidateAll,
  });

  const bulkStatusMut = useMutation({
    mutationFn: (payload) => bulkChangeAcademicStatus(payload),
    onSuccess: invalidateAll,
  });

  return {
    overview,
    collegeOptions: collegeOptionsQuery.data || [],
    colleges,
    departments,
    programs,
    modalities,
    tree,
    detail,
    mutations: {
      createCollege: createCollegeMut,
      updateCollege: updateCollegeMut,
      statusCollege: statusCollegeMut,
      createDepartment: createDepartmentMut,
      updateDepartment: updateDepartmentMut,
      statusDepartment: statusDepartmentMut,
      createProgram: createProgramMut,
      updateProgram: updateProgramMut,
      statusProgram: statusProgramMut,
      bulkStatus: bulkStatusMut,
    },
  };
}
