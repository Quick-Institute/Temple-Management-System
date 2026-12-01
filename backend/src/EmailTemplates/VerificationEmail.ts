/**
 * Email templates - plain, standard format.
 *
 * White background, one 600px column, Arial/Helvetica, a single button, short paragraphs, a small
 * grey footer. Inline styles only - no external CSS, fonts or images - so it looks the same in Gmail,
 * Outlook and Apple Mail.
 *
 * Default export: the confirmation email. Named export: the short "confirmed" follow-up.
 */

export type VerificationEmailInput = {
    firstName: string;
    templeName?: string | null;
    verifyUrl: string;
    expiresInHours: number;
    recipientEmail: string;
};

const escapeHtml = (value: string): string =>
    value
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");

const FONT = "Arial, Helvetica, sans-serif";
const INK = "#222222";
const MUTED = "#666666";
const RULE = "#dddddd";
const ACCENT = "#1a73e8";

export default function verificationEmail({
                                              firstName,
                                              templeName,
                                              verifyUrl,
                                              expiresInHours,
                                              recipientEmail,
                                          }: VerificationEmailInput): { subject: string; html: string; text: string } {
    const name = escapeHtml(firstName?.trim() || "there");
    const temple = templeName?.trim() ? escapeHtml(templeName.trim()) : null;
    const safeUrl = escapeHtml(verifyUrl);
    const safeEmail = escapeHtml(recipientEmail);
    const subject = "Confirm your email address";

    const where = temple ? ` for ${temple}` : "";

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${subject}</title>
</head>
<body style="margin:0;padding:0;background-color:#ffffff;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#ffffff;">
    <tr>
        <td align="center" style="padding:24px 12px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background-color:#ffffff;">
                <tr>
                    <td style="padding:0 8px;font-family:${FONT};font-size:15px;line-height:1.6;color:${INK};">

                        <p style="margin:0 0 16px 0;">Hello ${name},</p>

                        <p style="margin:0 0 16px 0;">
                            Thank you for registering${where} with the Temple Management System.
                            Please confirm your email address to activate your account.
                        </p>

                        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                            <tr>
                                <td align="center" style="padding:4px 0 22px 0;">
                                    <a href="${safeUrl}"
                                       style="display:inline-block;padding:11px 26px;background-color:${ACCENT};color:#ffffff;font-family:${FONT};font-size:15px;text-decoration:none;border-radius:4px;">
                                        Confirm email address
                                    </a>
                                </td>
                            </tr>
                        </table>

                        <p style="margin:0 0 8px 0;">If the button does not work, copy this address into your browser:</p>

                        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px 0;">
                            <tr>
                                <td style="background-color:#f5f5f5;border:1px solid ${RULE};border-radius:4px;padding:12px 14px;font-family:${FONT};font-size:13px;line-height:1.5;word-break:break-all;">
                                    <a href="${safeUrl}" style="color:${ACCENT};text-decoration:none;">${safeUrl}</a>
                                </td>
                            </tr>
                        </table>

                        <p style="margin:0 0 16px 0;">
                            This link will expire in ${expiresInHours} hours. If it has expired, you can request a new one
                            with the resend option on the sign-in page.
                        </p>

                        <p style="margin:0 0 16px 0;">
                            If you did not create this account, you can ignore this email. Your address will not be
                            confirmed until the link above is opened.
                        </p>

                        <p style="margin:0 0 4px 0;">Regards,</p>
                        <p style="margin:0 0 24px 0;">Temple Management System</p>

                        <hr style="border:none;border-top:1px solid ${RULE};margin:0 0 12px 0;">

                        <p style="margin:0;font-family:${FONT};font-size:12px;line-height:1.5;color:${MUTED};">
                            This message was sent to ${safeEmail} because this address was used to register an account.
                            Please do not reply to this email.
                        </p>

                    </td>
                </tr>
            </table>
        </td>
    </tr>
</table>
</body>
</html>`;

    const text = [
        `Hello ${firstName?.trim() || "there"},`,
        "",
        `Thank you for registering${templeName?.trim() ? ` for ${templeName.trim()}` : ""} with the Temple Management System. Please confirm your email address to activate your account.`,
        "",
        "Confirm your email address:",
        verifyUrl,
        "",
        `This link will expire in ${expiresInHours} hours. If it has expired, you can request a new one with the resend option on the sign-in page.`,
        "",
        "If you did not create this account, you can ignore this email.",
        "",
        "Regards,",
        "Temple Management System",
        "",
        "---",
        `This message was sent to ${recipientEmail}. Please do not reply to this email.`,
    ].join("\n");

    return {subject, html, text};
}

/** Short confirmation shown after the address is confirmed. */
export function emailConfirmed(firstName: string): { subject: string; html: string; text: string } {
    const name = escapeHtml(firstName?.trim() || "there");
    const subject = "Your email address is confirmed";

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${subject}</title>
</head>
<body style="margin:0;padding:0;background-color:#ffffff;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#ffffff;">
    <tr>
        <td align="center" style="padding:24px 12px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background-color:#ffffff;">
                <tr>
                    <td style="padding:0 8px;font-family:${FONT};font-size:15px;line-height:1.6;color:${INK};">

                        <p style="margin:0 0 16px 0;">Hello ${name},</p>

                        <p style="margin:0 0 16px 0;">
                            Your email address has been confirmed. Your account is now active.
                        </p>

                        <p style="margin:0 0 4px 0;">Thank you,</p>
                        <p style="margin:0 0 24px 0;">Temple Management System</p>

                        <hr style="border:none;border-top:1px solid ${RULE};margin:0 0 12px 0;">

                        <p style="margin:0;font-family:${FONT};font-size:12px;line-height:1.5;color:${MUTED};">
                            Please do not reply to this email.
                        </p>

                    </td>
                </tr>
            </table>
        </td>
    </tr>
</table>
</body>
</html>`;

    const text = [
        `Hello ${firstName?.trim() || "there"},`,
        "",
        "Your email address has been confirmed. Your account is now active.",
        "",
        "Thank you,",
        "Temple Management System",
    ].join("\n");

    return {subject, html, text};
}