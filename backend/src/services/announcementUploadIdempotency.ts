import {createHash} from "node:crypto";
import path from "node:path";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA256 = /^[0-9a-f]{64}$/i;

/** Request headers can be repeated; only a single string value is a valid upload token. */
export const singleUploadHeader = (value: string | string[] | undefined): string =>
    typeof value === "string" ? value.trim() : Array.isArray(value) ? (value[0] ?? "").trim() : "";

export type AnnouncementUploadIdentity = {
    templeId: string;
    announcementId: string;
    userId: string;
    uploadId: string;
    contentHash: string;
    originalName: string;
};

export const isValidAnnouncementUploadIdentity = (
    value: Pick<AnnouncementUploadIdentity, "uploadId" | "contentHash">
): boolean => UUID.test(value.uploadId) && SHA256.test(value.contentHash);

/** Deterministic, user and announcement scoped path for safely retrying a file upload. */
export const announcementUploadFilename = (identity: AnnouncementUploadIdentity): string => {
    if (!isValidAnnouncementUploadIdentity(identity)) {
        throw new Error("Invalid announcement upload identity.");
    }
    const extension = path.extname(identity.originalName).toLowerCase();
    const scope = [identity.templeId, identity.announcementId, identity.userId, identity.uploadId, identity.contentHash].join(":");
    return `${createHash("sha256").update(scope).digest("hex")}${extension}`;
};
