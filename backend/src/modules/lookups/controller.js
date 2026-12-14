import {
  listOfficeTypes as getOfficeTypes,
  listRoles as getRoles,
  listCollegesForAuth,
  listSchoolsForAuth,
  listDepartmentsForAuth,
  listProgramsForAuth,
  listProgramOfferingsById,
  getAcademicReferenceData,
} from './service.js';

export async function listOfficeTypes(_req, res, next) {
  try {
    res.status(200).json(await getOfficeTypes());
  } catch (err) {
    next(err);
  }
}

export async function listRoles(_req, res, next) {
  try {
    res.status(200).json(await getRoles());
  } catch (err) {
    next(err);
  }
}

export async function listCollegeLookup(req, res, next) {
  try {
    res.status(200).json(await listCollegesForAuth(req.auth));
  } catch (err) {
    next(err);
  }
}

export async function listSchoolLookup(req, res, next) {
  try {
    res.status(200).json(await listSchoolsForAuth(req.auth, req.query));
  } catch (err) {
    next(err);
  }
}

export async function listDepartmentLookup(req, res, next) {
  try {
    res.status(200).json(await listDepartmentsForAuth(req.auth, req.query));
  } catch (err) {
    next(err);
  }
}

export async function listProgramLookup(req, res, next) {
  try {
    res.status(200).json(await listProgramsForAuth(req.auth, req.query));
  } catch (err) {
    next(err);
  }
}

export async function listProgramOfferingLookup(req, res, next) {
  try {
    res.status(200).json(await listProgramOfferingsById(Number(req.params.programId)));
  } catch (err) {
    next(err);
  }
}

export async function getAcademicReference(_req, res, next) {
  try {
    res.status(200).json(await getAcademicReferenceData());
  } catch (err) {
    next(err);
  }
}
