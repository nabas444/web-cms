import { loadAuthorizedFile } from './service.js';

export async function getFile(req, res, next) {
  try {
    const fileId = Number(req.params.fileId);
    const { bytes, mimeType, originalName, purpose } = await loadAuthorizedFile(fileId, req.auth);
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${originalName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (purpose === 'USER_PHOTO') {
      res.setHeader('Cache-Control', 'private, max-age=3600');
    }
    res.status(200).send(bytes);
  } catch (err) {
    next(err);
  }
}
