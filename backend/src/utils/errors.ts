/**
 * One error shape for the whole API.
 *
 * Controllers throw `new ApiError(400, "Validation failed.", { errors })`; the handler in
 * src/server.ts turns it into JSON. Anything else becomes a 500 without leaking details.
 */
export type ApiErrorOptions = {
    code?: string;
    errors?: Record<string, string>;
};

export default class ApiError extends Error {
    status: number;
    code?: string;
    errors?: Record<string, string>;

    constructor(status: number, message: string, options: ApiErrorOptions = {}) {
        super(message);
        this.name = "ApiError";
        this.status = status;
        this.code = options.code;
        this.errors = options.errors;
    }

    static badRequest(message: string, errors?: Record<string, string>) {
        return new ApiError(400, message, {errors});
    }

    static unauthorized(message: string) {
        return new ApiError(401, message);
    }

    static notFound(message: string) {
        return new ApiError(404, message);
    }

    static conflict(message: string, errors?: Record<string, string>) {
        return new ApiError(409, message, {errors});
    }
}