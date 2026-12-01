import crypto from "crypto";
import jwt from "jsonwebtoken";

/** A 32-byte random token, hex encoded - used for the email confirmation link. */
export const randomToken = () => crypto.randomBytes(32).toString("hex");

/** Only this hash is stored; the raw token exists only inside the email. */
export const hashToken = (token: string) =>
    crypto.createHash("sha256").update(token).digest("hex");

const secret = (): string => {
    const value = process.env.JWT_SECRET;
    if (!value) {
        throw new Error(
            "JWT_SECRET is not set. Copy backend/.env.example to backend/.env and fill it in."
        );
    }
    return value;
};

export type TokenPayload = {
    sub: string;
    email: string;
    role: string;
};

/** Seven-day session token returned by /auth/register. */
export const sign = (user: { id: string; email: string; role: string }) =>
    jwt.sign(
        {sub: String(user.id), email: user.email, role: user.role},
        secret(),
        {expiresIn: "7d"}
    );

export const verify = (token: string): TokenPayload =>
    jwt.verify(token, secret()) as TokenPayload;