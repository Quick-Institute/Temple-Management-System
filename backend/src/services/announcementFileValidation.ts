import {open} from "node:fs/promises";

export const ANNOUNCEMENT_MAX_FILES = 5;
export const ANNOUNCEMENT_MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024;

/** Verify the file signature after upload; request MIME headers alone are not trustworthy. */
export const hasAllowedAnnouncementFileSignature = async (
    file: {path: string; mimetype: string}
): Promise<boolean> => {
    const handle = await open(file.path, "r");
    try {
        const header = Buffer.alloc(12);
        const {bytesRead} = await handle.read(header, 0, header.length, 0);
        const bytes = header.subarray(0, bytesRead);
        switch (file.mimetype) {
            case "image/jpeg":
                return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
            case "image/png":
                return bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
            case "image/webp":
                return bytes.length >= 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
            case "application/pdf":
                return bytes.length >= 5 && bytes.toString("ascii", 0, 5) === "%PDF-";
            default:
                return false;
        }
    } finally {
        await handle.close();
    }
};
