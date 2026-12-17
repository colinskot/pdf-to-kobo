// Issues short-lived tokens so the browser can upload the ebook straight to Vercel Blob.
import { handleUpload } from '@vercel/blob/client';
import { useBlob } from '../lib/store.js';
import { json, readJSONBody } from '../lib/http.js';
export default async function handler(req, res) {
  if (!useBlob) return json(res, 404, { error: 'Blob storage is not set up' });
  try {
    const body = await readJSONBody(req);
    const result = await handleUpload({
      body, request: req,
      onBeforeGenerateToken: async (pathname) => {
        // files/<random folder>/<plain name>: the folder keeps it private, the name
        // stays exactly as written so Kobo still sees ".kepub.epub".
        if (!/^files\/[A-Za-z0-9]{16}\/[A-Za-z0-9._-]{1,120}\.(kepub\.epub|epub|mobi)$/.test(pathname)) throw new Error('Bad file name');
        return {
          allowedContentTypes: ['application/epub+zip', 'application/x-mobipocket-ebook'],
          maximumSizeInBytes: 50 * 1024 * 1024, // books made from PDFs are far smaller; a lower cap limits abuse
          addRandomSuffix: false,
          ttlDays: 1,
        };
      },
      onUploadCompleted: async () => {},
    });
    json(res, 200, result);
  } catch (e) {
    json(res, 400, { error: e.message || 'Upload refused' });
  }
}
