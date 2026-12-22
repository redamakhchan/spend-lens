import multipart from '@fastify/multipart';
import type { ApiError, ImportResult } from '@spend-lens/shared';
import type { FastifyInstance } from 'fastify';
import { parseInvoiceCsv } from './parse';
import { replaceImport } from './store';

/** The 20,000-row seed file is about 2 MB. */
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

export async function importRoutes(app: FastifyInstance) {
  await app.register(multipart, { limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } });

  app.post<{ Reply: ImportResult | ApiError }>('/imports', async (req, reply) => {
    if (!req.isMultipart()) {
      return reply.code(400).send({ message: 'Send the file as multipart/form-data in a field named "file".' });
    }
    const file = await req.file();
    if (!file) return reply.code(400).send({ message: 'No file uploaded.' });

    if (!/\.csv$/i.test(file.filename)) {
      // Drain the stream so the request completes cleanly.
      file.file.resume();
      return reply.code(400).send({ message: 'Only CSV files are accepted (.csv).' });
    }

    // Throws a 413 (RequestFileTooLargeError) past MAX_UPLOAD_BYTES.
    const parsed = parseInvoiceCsv(await file.toBuffer());
    if (!parsed.ok) return reply.code(400).send({ message: parsed.message });

    const { lines, rejected, errors, errorsTruncated } = parsed;
    // A file with no valid row changes nothing, so one bad file can't wipe the data.
    const importId = lines.length > 0 ? await replaceImport(app.db, { filename: file.filename, lines, rejected }) : null;

    req.log.info({ importId, imported: lines.length, rejected }, 'import finished');
    return { importId, imported: lines.length, rejected, errors, errorsTruncated };
  });
}
