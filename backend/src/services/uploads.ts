import multer from "multer";
import {createHash, randomUUID} from "node:crypto";
import ApiError from "../utils/errors.js";

/*
 * Images uploaded to Cloudinary.
 *
 * The **credentials** are configuration and live in backend/.env:
 *
 *   CLOUDINARY_CLOUD_NAME   the cloud
 *   CLOUDINARY_API_KEY      the key
 *   CLOUDINARY_API_SECRET   the secret - only ever used to sign a request, never sent
 *
 * The **folder** is not configuration: it is decided here, per section, in code. That is the point of
 * UPLOAD_KINDS - every section that stores pictures gets one entry, and the folder, the size limit,
 * the accepted types and the two refusal messages all follow from it:
 *
 *   avatar   ->  temple-management/avatar/<uuid>
 *   events   ->  temple-management/events/<uuid>
 *   ... a new section is one entry, no .env change and no new service.
 *
 * The two calls Cloudinary needs (upload one file, destroy one file) are signed form posts made with
 * `fetch` and a SHA-256 signature, so no SDK dependency was added to package.json.
 *
 * Why SHA-256 and not Cloudinary's default SHA-1: the signature is a keyed digest of parameters with
 * CLOUDINARY_API_SECRET appended, so the hash function is the only thing standing between the secret
 * and a collision attack, and SHA-1 is broken for that purpose (GitHub code scanning flags it as
 * "Use of a broken or weak cryptographic algorithm"). Cloudinary accepts SHA-256 when the request
 * carries `signature_algorithm=sha256` - signing that parameter along with the rest is what selects
 * it, and it must be in the signed string as well as in the form body.
 */

/** The parent folder inside the Cloudinary media library. In code, not in .env. */
export const CLOUDINARY_BASE_FOLDER = "temple-management";

const MB = 1024 * 1024;

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const IMAGE_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp"];

export type UploadKind = "avatar" | "events" | "announcements";

type KindRules = {
    /** Sub-folder under CLOUDINARY_BASE_FOLDER. */
    folder: string;
    /** Cloudinary's resource type: "image" for pictures, "auto" when a kind also takes PDFs. */
    resourceType: "image" | "auto";
    /** Largest file accepted, in bytes. */
    maxBytes: number;
    /** How many files one request may carry. */
    maxFiles: number;
    mimeTypes: string[];
    extensions: string[];
    /** The message a wrong-type refusal shows. */
    rejected: string;
    /** The message the size limit shows. */
    tooBig: string;
};

/**
 * One entry per section that stores files. `avatar` allows 5 MB - a phone camera picture is often
 * 2-4 MB, and the old 2 MB limit turned people away for no reason.
 */
export const UPLOAD_KINDS: Record<UploadKind, KindRules> = {
    avatar: {
        folder: "avatar",
        resourceType: "image",
        maxBytes: 5 * MB,
        maxFiles: 1,
        mimeTypes: IMAGE_TYPES,
        extensions: IMAGE_EXTENSIONS,
        rejected: "Use a JPG, PNG or WebP picture.",
        tooBig: "The picture must be 5 MB or smaller.",
    },
    events: {
        folder: "events",
        resourceType: "image",
        maxBytes: 5 * MB,
        maxFiles: 5,
        mimeTypes: IMAGE_TYPES,
        extensions: IMAGE_EXTENSIONS,
        rejected: "Use a JPG, PNG or WebP picture.",
        tooBig: "Each picture must be 5 MB or smaller.",
    },
    announcements: {
        folder: "announcements",
        resourceType: "auto",
        maxBytes: 5 * MB,
        maxFiles: 5,
        mimeTypes: [...IMAGE_TYPES, "application/pdf"],
        extensions: [...IMAGE_EXTENSIONS, ".pdf"],
        rejected: "Only JPEG, PNG, WebP and PDF files are allowed.",
        tooBig: "Each file must be 5 MB or smaller.",
    },
};

/** `temple-management/avatar` - the folder this section's files are filed under. */
export const cloudinaryFolder = (kind: UploadKind): string =>
    `${CLOUDINARY_BASE_FOLDER}/${UPLOAD_KINDS[kind].folder}`;

const CLOUD_NAME = () => (process.env.CLOUDINARY_CLOUD_NAME ?? "").trim();
const API_KEY = () => (process.env.CLOUDINARY_API_KEY ?? "").trim();
const API_SECRET = () => (process.env.CLOUDINARY_API_SECRET ?? "").trim();
const API_BASE = "https://api.cloudinary.com/v1_1";

export const cloudinaryConfigured = (): boolean => Boolean(CLOUD_NAME() && API_KEY() && API_SECRET());

const assertConfigured = () => {
    if (cloudinaryConfigured()) return;
    throw new ApiError(
        503,
        "Picture storage is not configured. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET on the server.",
        {code: "CLOUDINARY_NOT_CONFIGURED"}
    );
};

/**
 * The signature algorithm every request declares. It is signed like any other parameter, which is how
 * Cloudinary is told which digest to check - SHA-1 stays its default only for callers that do not say.
 */
const SIGNATURE_ALGORITHM = "sha256";

/**
 * Cloudinary's signature: the signed parameters, sorted by name, joined as `k=v&k=v`, with the API
 * secret appended and hashed with SHA-256. `file`, `api_key` and the resource type are never part of
 * it; `signature_algorithm` is, and is sent in the form as well.
 */
const sign = (params: Record<string, string>): string => {
    const toSign = Object.keys(params)
        .sort()
        .map((key) => `${key}=${params[key]}`)
        .join("&");
    return createHash("sha256").update(`${toSign}${API_SECRET()}`).digest("hex");
};

export type StoredFile = {
    /** The https URL to render (or download). */
    url: string;
    /** Cloudinary's public id - what destroy needs. */
    publicId: string;
    /** Where it was filed, so the media library stays readable. */
    folder: string;
};

type CloudinaryAnswer = {
    secure_url?: string;
    public_id?: string;
    error?: { message?: string };
};

/** Cloudinary not reachable (DNS, timeout, connection refused) - a 503, not a stack trace. */
const unreachable = () =>
    new ApiError(503, "Cloudinary could not be reached. Please try again in a moment.", {
        code: "CLOUDINARY_UNREACHABLE",
    });

/** One place where the network call happens, so a dead connection cannot surface as a 500. */
const callCloudinary = async (path: string, init: RequestInit): Promise<Response> => {
    try {
        return await fetch(`${API_BASE}/${CLOUD_NAME()}/${path}`, init);
    } catch {
        throw unreachable();
    }
};

/**
 * Uploads one file for one section and answers the URL to store plus the public id to keep.
 *
 * The public id carries a random UUID, so two people uploading `photo.jpg` never overwrite each
 * other, and the folder comes from UPLOAD_KINDS - never from a request parameter.
 */
export const uploadFile = async (
    kind: UploadKind,
    file: { buffer: Buffer; mimetype: string; size: number; originalname?: string }
): Promise<StoredFile> => {
    assertConfigured();
    const rules = UPLOAD_KINDS[kind];

    if (!rules.mimeTypes.includes(file.mimetype)) {
        throw ApiError.badRequest(rules.rejected, {file: rules.rejected});
    }
    if (file.size > rules.maxBytes) {
        throw ApiError.badRequest(rules.tooBig, {file: rules.tooBig});
    }

    const folder = cloudinaryFolder(kind);
    const params: Record<string, string> = {
        folder,
        public_id: `file-${randomUUID()}`,
        signature_algorithm: SIGNATURE_ALGORITHM,
        timestamp: String(Math.floor(Date.now() / 1000)),
    };

    const form = new FormData();
    form.set("file", new Blob([new Uint8Array(file.buffer)], {type: file.mimetype}), file.originalname || "upload");
    form.set("api_key", API_KEY());
    for (const [key, value] of Object.entries(params)) form.set(key, value);
    form.set("signature", sign(params));

    const response = await callCloudinary(`${rules.resourceType}/upload`, {
        method: "POST",
        body: form,
    });
    const answer = (await response.json().catch(() => null)) as CloudinaryAnswer | null;

    if (!response.ok || !answer?.secure_url || !answer?.public_id) {
        throw new ApiError(
            502,
            answer?.error?.message
                ? `Cloudinary refused the file: ${answer.error.message}`
                : "The file could not be uploaded to Cloudinary.",
            {code: "CLOUDINARY_UPLOAD_FAILED"}
        );
    }

    return {url: answer.secure_url, publicId: answer.public_id, folder};
};

/**
 * Destroys one file. Called when a picture is replaced or removed, so no orphaned uploads are left
 * behind. A failure is reported but never blocks the database change the person asked for.
 */
export const destroyFile = async (publicId: string, kind: UploadKind = "avatar"): Promise<boolean> => {
    if (!publicId || !cloudinaryConfigured()) return false;

    const params: Record<string, string> = {
        public_id: publicId,
        signature_algorithm: SIGNATURE_ALGORITHM,
        timestamp: String(Math.floor(Date.now() / 1000)),
    };

    const body = new URLSearchParams({...params, api_key: API_KEY(), signature: sign(params)});
    let response: Response;
    try {
        response = await callCloudinary(`${UPLOAD_KINDS[kind].resourceType}/destroy`, {
            method: "POST",
            headers: {"Content-Type": "application/x-www-form-urlencoded"},
            body,
        });
    } catch {
        /* Destroy is best effort - the caller only warns, the row has already been changed. */
        return false;
    }

    if (!response.ok) return false;
    const answer = (await response.json().catch(() => null)) as { result?: string } | null;
    /* "ok" when it was there, "not found" when it was already gone - both mean it is not coming back. */
    return answer?.result === "ok" || answer?.result === "not found";
};

/**
 * The multer instance for one section. Memory storage, because the bytes go straight on to Cloudinary
 * and are never written to this server's disk; the size cap and the type check come from UPLOAD_KINDS.
 */
export const uploaderFor = (kind: UploadKind) => {
    const rules = UPLOAD_KINDS[kind];

    return multer({
        storage: multer.memoryStorage(),
        fileFilter: (_req, file, callback) => {
            const extension = `.${(file.originalname.split(".").pop() ?? "").toLowerCase()}`;
            if (!rules.mimeTypes.includes(file.mimetype) || !rules.extensions.includes(extension)) {
                callback(ApiError.badRequest(rules.rejected, {file: rules.rejected}));
                return;
            }
            callback(null, true);
        },
        limits: {fileSize: rules.maxBytes, files: rules.maxFiles},
    });
};

/** The readable 400 multer's own errors become. */
export const uploadError = (kind: UploadKind, error: unknown): ApiError => {
    const rules = UPLOAD_KINDS[kind];

    if (error instanceof multer.MulterError) {
        if (error.code === "LIMIT_FILE_SIZE") {
            return ApiError.badRequest(rules.tooBig, {file: rules.tooBig});
        }
        if (error.code === "LIMIT_FILE_COUNT" || error.code === "LIMIT_UNEXPECTED_FILE") {
            const message = "That is more files than this section accepts.";
            return ApiError.badRequest(message, {file: message});
        }
        return ApiError.badRequest(error.message, {file: error.message});
    }

    return error instanceof ApiError ? error : ApiError.badRequest(rules.rejected, {file: rules.rejected});
};