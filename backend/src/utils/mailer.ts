import nodemailer from "nodemailer";
import * as PlatformSettings from "../models/PlatformSettings.js";

/**
 * SMTP mail delivery.
 *
 * All credentials come from backend/.env:
 *   SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, MAIL_FROM, MAIL_REPLY_TO
 *
 * There is no second transport on purpose: if SMTP is not configured, `mail()` reports it instead of
 * pretending to send, and registration still succeeds - the user can ask for another link later.
 */
const port = Number(process.env.SMTP_PORT ?? 587);

const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: process.env.SMTP_SECURE
        ? process.env.SMTP_SECURE === "true"
        : port === 465,
    auth: process.env.SMTP_USER
        ? {user: process.env.SMTP_USER, pass: process.env.SMTP_PASS}
        : undefined,
});

export type MailResult = {
    sent: boolean;
    error?: string;
    messageId?: string;
};

/** True when both the server and the account are configured. */
export const mailConfigured = () =>
    Boolean(process.env.SMTP_HOST && process.env.SMTP_USER);

/**
 * Sends one message. Never throws: a mail failure must not fail a registration.
 */
export const mail = async (
    to: string,
    subject: string,
    html: string,
    text: string
): Promise<MailResult> => {
    if (!mailConfigured()) {
        const error =
            "SMTP is not configured. Set SMTP_HOST, SMTP_USER and SMTP_PASS in backend/.env.";
        console.warn(`[mail] ${error} (skipped sending to ${to})`);
        return {sent: false, error};
    }

    /*
     * The display name and the reply-to address are platform settings: they are what a recipient
     * sees and where a reply lands, so they belong on the administrator's page rather than in an
     * environment file. A settings read that fails must not stop the mail, so it falls back to the
     * environment values it used before.
     */
    let fromName = "";
    let replyTo = "";
    try {
        const envelope = await PlatformSettings.mailEnvelope();
        fromName = envelope.fromName;
        replyTo = envelope.replyTo;
    } catch {
        /* defaults below */
    }

    try {
        const info = await transporter.sendMail({
            from:
                process.env.MAIL_FROM ||
                `${fromName || "Temple Management System"} <${process.env.SMTP_USER || "no-reply@temple.local"}>`,
            sender: process.env.SMTP_USER,
            replyTo: process.env.MAIL_REPLY_TO || replyTo || process.env.SMTP_USER,
            to,
            subject,
            text,
            html,
        });

        console.log(`[mail] sent to ${to} - ${info.messageId}`);
        return {sent: true, messageId: info.messageId};
    } catch (error) {
        const message = (error as Error).message;
        console.error(`[mail] failed to send to ${to}: ${message}`);
        return {sent: false, error: message};
    }
};

/** Called once at startup so a wrong password shows up in the terminal, not in a request. */
export const verifyMailer = async () => {
    if (!mailConfigured()) {
        console.warn(
            "[mail] SMTP is not configured - confirmation emails will not be sent until SMTP_HOST, SMTP_USER and SMTP_PASS are set."
        );
        return;
    }
    try {
        await transporter.verify();
        console.log(`[mail] SMTP ready: ${process.env.SMTP_HOST}`);
    } catch (error) {
        console.error(`[mail] SMTP check failed: ${(error as Error).message}`);
    }
};