import path from "node:path";
import {tmpdir} from "node:os";

/**
 * Where the files the API writes for itself live - today that is announcement attachments.
 *
 * Locally:      backend/uploads/<section>          (kept between restarts)
 * On Vercel:    /tmp/uploads/<section>             (the only writable folder; emptied on every cold start)
 *
 * UPLOAD_DIR overrides both, which is how a container with a real volume should be pointed at it.
 * Anything that must survive belongs in Cloudinary (profile pictures already do) or a bucket - see
 * the note in DEPLOYMENT.md.
 */
export const localUploadRoot = process.env.UPLOAD_DIR
    ? path.resolve(process.env.UPLOAD_DIR)
    : process.env.VERCEL
        ? path.join(tmpdir(), "uploads")
        : path.resolve(process.cwd(), "uploads");

/** One folder per section, so the served URL says what the file is. */
export const uploadDirFor = (section: string): string => path.join(localUploadRoot, section);