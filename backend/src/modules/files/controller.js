import { loadAuthorizedFile } from './service.js';
import { sanitizeDownloadFilename } from '../../utils/fileMagic.js';

export async function getFile(req, res, next) {
  try {
    const fileId = Number(req.params.fileId);
    const { bytes, mimeType, originalName, purpose } = await loadAuthorizedFile(fileId, req.auth);
    const safeName = sanitizeDownloadFilename(originalName, 'file');
    const disposition = purpose === 'USER_PHOTO' ? 'inline' : 'attachment';
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Content-Disposition', `${disposition}; filename="${safeName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    if (purpose === 'USER_PHOTO') {
      res.setHeader('Cache-Control', 'private, max-age=3600');
    }
    res.status(200).send(bytes);
  } catch (err) {
    next(err);
  }
}
