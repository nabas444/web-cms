import { useQuery } from '@tanstack/react-query';
import {
  getCollegeAcademicDetail,
  getCollegeAcademicOverview,
  getCollegeAcademicTree,
  listCollegeAcademicDepartments,
  listCollegeAcademicModalities,
  listCollegeAcademicPrograms,
} from '../api/endpoints/academicStructure.js';

export const COLLEGE_ACADEMIC_KEYS = {
  all: ['college-academic-structure'],
  overview: ['college-academic-structure', 'overview'],
  departments: (params) => ['college-academic-structure', 'departments', params],
  programs: (params) => ['college-academic-structure', 'programs', params],
  modalities: ['college-academic-structure', 'modalities'],
  tree: (params) => ['college-academic-structure', 'tree', params],
  detail: (entityType, entityId) => ['college-academic-structure', 'detail', entityType, entityId],
};

/**
 * Read-only hook for College Admin Academic Structure (/college/academic-structure).
 * Uses GET endpoints only, strictly server-scoped to the signed-in College Admin's college.
 */
export function useCollegeAcademicStructure({
  viewMode = 'table',
  activeTab = 'departments',
  departmentQuery = {},
  programQuery = {},
  treeQuery = {},
  selectedEntity = null,
} = {}) {
  const overview = useQuery({
    queryKey: COLLEGE_ACADEMIC_KEYS.overview,
    queryFn: getCollegeAcademicOverview,
  });

  const departmentOptionsQuery = useQuery({
    queryKey: COLLEGE_ACADEMIC_KEYS.departments({ pageSize: 100 }),
    queryFn: () => listCollegeAcademicDepartments({ pageSize: 100 }),
  });

  const departments = useQuery({
    queryKey: COLLEGE_ACADEMIC_KEYS.departments(departmentQuery),
    queryFn: () => listCollegeAcademicDepartments(departmentQuery),
    enabled: viewMode === 'table' && activeTab === 'departments',
  });

  const programs = useQuery({
    queryKey: COLLEGE_ACADEMIC_KEYS.programs(programQuery),
    queryFn: () => listCollegeAcademicPrograms(programQuery),
    enabled: viewMode === 'table' && activeTab === 'programs',
  });

  const modalities = useQuery({
    queryKey: COLLEGE_ACADEMIC_KEYS.modalities,
    queryFn: listCollegeAcademicModalities,
    enabled: viewMode === 'table' && activeTab === 'modalities',
  });

  const tree = useQuery({
    queryKey: COLLEGE_ACADEMIC_KEYS.tree(treeQuery),
    queryFn: () => getCollegeAcademicTree(treeQuery),
    enabled: viewMode === 'tree',
  });

  const detail = useQuery({
    queryKey: COLLEGE_ACADEMIC_KEYS.detail(selectedEntity?.entityType, selectedEntity?.id),
    queryFn: () => getCollegeAcademicDetail(selectedEntity.entityType, selectedEntity.id),
    enabled: Boolean(selectedEntity?.entityType && selectedEntity?.id),
  });

  return {
    overview,
    departmentOptions: departmentOptionsQuery.data?.items || [],
    departments,
    programs,
    modalities,
    tree,
    detail,
  };
}
