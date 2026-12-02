/**
 * The "reset your password" email.
 *
 * Deliberately the same shape as VerificationEmail.ts - white background, one 600px column,
 * Arial/Helvetica, a single button, inline styles only - so the two messages read as a pair. The
 * wording is plain about what happened and what to do if it was not you.
 */

export type PasswordResetEmailInput = {
    firstName: string;
    templeName?: string | null;
    resetUrl: string;
    expiresInMinutes: number;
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

const CSS = {
    body: `margin:0;padding:0;background-color:${PAPER};`,
    page: `width:100%;border-collapse:collapse;background-color:${PAPER};`,
    pageGutter: "padding:24px 12px;text-align:center;",
    card: "width:100%;max-width:600px;margin:0 auto;border-collapse:collapse;background-color:" + PAPER + ";",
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

export default function passwordResetEmail({
                                               firstName,
                                               templeName,
                                               resetUrl,
                                               expiresInMinutes,
                                               recipientEmail,
                                           }: PasswordResetEmailInput): {
    subject: string;
    html: string;
    text: string
} {
    const name = escapeHtml((firstName ?? "").trim() || "there");
    const temple = templeName?.trim() ? escapeHtml(templeName.trim()) : null;
    const safeUrl = escapeHtml(resetUrl);
    const safeEmail = escapeHtml(recipientEmail);
    const subject = "Reset your password";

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
                            Somebody asked to reset the password${where} on the Temple Management System.
                            Choose a new one with the button below.
                        </p>

                        <table role="presentation" style="${CSS.table}">
                            <tr>
                                <td style="${CSS.buttonCell}">
                                    <a href="${safeUrl}" style="${CSS.button}">
                                        Choose a new password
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
                            This link can be used once and expires in ${expiresInMinutes} minutes. If it has expired,
                            ask for a new one from the sign-in page.
                        </p>

                        <p style="${CSS.paragraph}">
                            If you did not ask for this, you can ignore this email - your password stays as it is, and
                            nobody else can open the link.
                        </p>

                        <p style="${CSS.signOff}">Regards,</p>
                        <p style="${CSS.signOffLast}">Temple Management System</p>

                        <hr style="${CSS.rule}">

                        <p style="${CSS.footer}">
                            This message was sent to ${safeEmail} because a password reset was requested for that account.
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
        `Hello ${(firstName ?? "").trim() || "there"},`,
        "",
        `Somebody asked to reset the password${templeName?.trim() ? ` for ${templeName.trim()}` : ""} on the Temple Management System. Choose a new one here:`,
        "",
        resetUrl,
        "",
        `This link can be used once and expires in ${expiresInMinutes} minutes.`,
        "If you did not ask for this, you can ignore this email - your password stays as it is.",
        "",
        "Regards,",
        "Temple Management System",
    ].join("\n");

    return {subject, html, text};
}