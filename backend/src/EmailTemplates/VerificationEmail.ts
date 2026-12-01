/**
 * Email templates - plain, standard format.
 *
 * White background, one 600px column, Arial/Helvetica, a single button, short paragraphs, a small
 * grey footer. Inline styles only - no external CSS, fonts or images - so it looks the same in Gmail,
 * Outlook and Apple Mail.
 *
 * Every style lives in the CSS map below and is injected as a complete attribute value, and the
 * layout uses CSS instead of the legacy table attributes (`width`, `cellpadding`, `cellspacing`,
 * `border`, `align`), so the markup is modern and validators stay quiet.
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
const PAPER = "#ffffff";
const PANEL = "#f5f5f5";

/** Inline declarations. Kept in one place so the markup below stays readable. */
const CSS = {
    body: `margin:0;padding:0;background-color:${PAPER};`,
    page: `width:100%;border-collapse:collapse;background-color:${PAPER};`,
    pageGutter: "padding:24px 12px;text-align:center;",
    card: `width:100%;max-width:600px;margin:0 auto;border-collapse:collapse;background-color:${PAPER};`,
    content: `padding:0 8px;font-family:${FONT};font-size:15px;line-height:1.6;color:${INK};text-align:left;`,
    paragraph: "margin:0 0 16px 0;",
    paragraphTight: "margin:0 0 8px 0;",
    signOff: "margin:0 0 4px 0;",
    signOffLast: "margin:0 0 24px 0;",
    buttonCell: "padding:4px 0 22px 0;text-align:center;",
    button: `display:inline-block;padding:11px 26px;background-color:${ACCENT};color:${PAPER};font-family:${FONT};font-size:15px;text-decoration:none;border-radius:4px;`,
    linkBox: `background-color:${PANEL};border:1px solid ${RULE};border-radius:4px;padding:12px 14px;font-family:${FONT};font-size:13px;line-height:1.5;word-break:break-all;`,
    link: `color:${ACCENT};text-decoration:none;`,
    rule: `border:0;border-top:1px solid ${RULE};margin:0 0 12px 0;`,
    footer: `margin:0;font-family:${FONT};font-size:12px;line-height:1.5;color:${MUTED};`,
    table: "width:100%;border-collapse:collapse;",
    tableSpaced: "width:100%;border-collapse:collapse;margin:0 0 16px 0;",
} as const;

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
<body style="${CSS.body}">
<table role="presentation" style="${CSS.page}">
    <tr>
        <td style="${CSS.pageGutter}">
            <table role="presentation" style="${CSS.card}">
                <tr>
                    <td style="${CSS.content}">

                        <p style="${CSS.paragraph}">Hello ${name},</p>

                        <p style="${CSS.paragraph}">
                            Thank you for registering${where} with the Temple Management System.
                            Please confirm your email address to activate your account.
                        </p>

                        <table role="presentation" style="${CSS.table}">
                            <tr>
                                <td style="${CSS.buttonCell}">
                                    <a href="${safeUrl}" style="${CSS.button}">
                                        Confirm email address
                                    </a>
                                </td>
                            </tr>
                        </table>

                        <p style="${CSS.paragraphTight}">If the button does not work, copy this address into your browser:</p>

                        <table role="presentation" style="${CSS.tableSpaced}">
                            <tr>
                                <td style="${CSS.linkBox}">
                                    <a href="${safeUrl}" style="${CSS.link}">${safeUrl}</a>
                                </td>
                            </tr>
                        </table>

                        <p style="${CSS.paragraph}">
                            This link will expire in ${expiresInHours} hours. If it has expired, you can request a new one
                            with the resend option on the sign-in page.
                        </p>

                        <p style="${CSS.paragraph}">
                            If you did not create this account, you can ignore this email. Your address will not be
                            confirmed until the link above is opened.
                        </p>

                        <p style="${CSS.signOff}">Regards,</p>
                        <p style="${CSS.signOffLast}">Temple Management System</p>

                        <hr style="${CSS.rule}">

                        <p style="${CSS.footer}">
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
<body style="${CSS.body}">
<table role="presentation" style="${CSS.page}">
    <tr>
        <td style="${CSS.pageGutter}">
            <table role="presentation" style="${CSS.card}">
                <tr>
                    <td style="${CSS.content}">

                        <p style="${CSS.paragraph}">Hello ${name},</p>

                        <p style="${CSS.paragraph}">
                            Your email address has been confirmed. Your account is now active.
                        </p>

                        <p style="${CSS.signOff}">Thank you,</p>
                        <p style="${CSS.signOffLast}">Temple Management System</p>

                        <hr style="${CSS.rule}">

                        <p style="${CSS.footer}">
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