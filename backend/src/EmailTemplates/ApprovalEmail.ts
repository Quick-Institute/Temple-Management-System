/**
 * The two emails a Temple Admin gets once the office has decided.
 *
 * Same shell as the confirmation email (600px, Arial, inline styles, one button) so the four
 * messages the system sends look like one system.
 *
 *   approvalEmail  - the account is live, here is where to sign in
 *   rejectionEmail - the registration was not approved, and here is the reason the office gave
 *
 * The rejection email quotes the office's note verbatim, which is why it is escaped before it is put
 * in the markup: that text is typed by a person and must not be able to inject anything.
 */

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
    card: `width:100%;max-width:600px;margin:0 auto;border-collapse:collapse;background-color:${PAPER};`,
    content: `padding:0 8px;font-family:${FONT};font-size:15px;line-height:1.6;color:${INK};text-align:left;`,
    paragraph: "margin:0 0 16px 0;",
    paragraphTight: "margin:0 0 8px 0;",
    signOff: "margin:0 0 4px 0;",
    signOffLast: "margin:0 0 24px 0;",
    buttonCell: "padding:4px 0 22px 0;text-align:center;",
    button: `display:inline-block;padding:11px 26px;background-color:${ACCENT};color:${PAPER};font-family:${FONT};font-size:15px;text-decoration:none;border-radius:4px;`,
    noteBox: `background-color:${PANEL};border:1px solid ${RULE};border-radius:4px;padding:12px 14px;font-family:${FONT};font-size:14px;line-height:1.6;`,
    rule: `border:0;border-top:1px solid ${RULE};margin:0 0 12px 0;`,
    footer: `margin:0;font-family:${FONT};font-size:12px;line-height:1.5;color:${MUTED};`,
    table: "width:100%;border-collapse:collapse;",
    tableSpaced: "width:100%;border-collapse:collapse;margin:0 0 16px 0;",
} as const;

/** Opens and closes the shared shell so the two messages only describe their own middle. */
const shell = (subject: string, body: string, footer: string): string => `<!DOCTYPE html>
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
${body}
                        <hr style="${CSS.rule}">

                        <p style="${CSS.footer}">
                            ${footer}
                        </p>

                    </td>
                </tr>
            </table>
        </td>
    </tr>
</table>
</body>
</html>`;

export type ApprovalEmailInput = {
    firstName: string;
    /** Where to sign in. */
    signInUrl: string;
    recipientEmail: string;
};

/** The account is approved and can sign in. */
export default function approvalEmail({
                                          firstName,
                                          signInUrl,
                                          recipientEmail,
                                      }: ApprovalEmailInput): { subject: string; html: string; text: string } {
    const name = escapeHtml(firstName?.trim() || "there");
    const safeUrl = escapeHtml(signInUrl);
    const safeEmail = escapeHtml(recipientEmail);
    const subject = "Your Temple Admin account is approved";

    const body = `
                        <p style="${CSS.paragraph}">Hello ${name},</p>

                        <p style="${CSS.paragraph}">
                            Quick Solutions (PVT) Ltd. has approved your registration as a Temple Administrator.
                            You can sign in now and register the details of your temple.
                        </p>

                        <table role="presentation" style="${CSS.table}">
                            <tr>
                                <td style="${CSS.buttonCell}">
                                    <a href="${safeUrl}" style="${CSS.button}">
                                        Sign in to your account
                                    </a>
                                </td>
                            </tr>
                        </table>

                        <p style="${CSS.paragraphTight}">If the button does not work, copy this address into your browser:</p>

                        <table role="presentation" style="${CSS.tableSpaced}">
                            <tr>
                                <td style="${CSS.noteBox}">
                                    <a href="${safeUrl}" style="color:${ACCENT};text-decoration:none;">${safeUrl}</a>
                                </td>
                            </tr>
                        </table>

                        <p style="${CSS.paragraph}">
                            After signing in, use the temple registration form to send your temple to the office
                            for its own review. Keep your password to yourself - the office never asks for it.
                        </p>

                        <p style="${CSS.signOff}">Welcome,</p>
                        <p style="${CSS.signOffLast}">Temple Management System</p>`;

    const text = [
        `Hello ${firstName?.trim() || "there"},`,
        "",
        "Quick Solutions (PVT) Ltd. has approved your registration as a Temple Administrator. You can sign in now and register the details of your temple.",
        "",
        "Sign in:",
        signInUrl,
        "",
        "After signing in, use the temple registration form to send your temple to the office for its own review. Keep your password to yourself - the office never asks for it.",
        "",
        "Welcome,",
        "Temple Management System",
        "",
        "---",
        `This message was sent to ${recipientEmail}. Please do not reply to this email.`,
    ].join("\n");

    return {
        subject,
        html: shell(
            subject,
            body,
            `This message was sent to ${safeEmail} because this address was used to register a Temple Administrator account. Please do not reply to this email.`
        ),
        text,
    };
}

export type RejectionEmailInput = {
    firstName: string;
    /** The office's reason, quoted as written. */
    reason: string;
    /** Where to register again, once the reason is answered. */
    registerUrl: string;
    recipientEmail: string;
};

/** The registration was not approved, with the reason in the office's own words. */
export function rejectionEmail({
                                   firstName,
                                   reason,
                                   registerUrl,
                                   recipientEmail,
                               }: RejectionEmailInput): { subject: string; html: string; text: string } {
    const name = escapeHtml(firstName?.trim() || "there");
    const safeReason = escapeHtml(reason?.trim() || "No reason was given.");
    const safeUrl = escapeHtml(registerUrl);
    const safeEmail = escapeHtml(recipientEmail);
    const subject = "Your Temple Admin registration was not approved";

    const body = `
                        <p style="${CSS.paragraph}">Hello ${name},</p>

                        <p style="${CSS.paragraph}">
                            Quick Solutions (PVT) Ltd. has reviewed your registration as a Temple Administrator and could
                            not approve it. This is the reason they gave:
                        </p>

                        <table role="presentation" style="${CSS.tableSpaced}">
                            <tr>
                                <td style="${CSS.noteBox}">${safeReason}</td>
                            </tr>
                        </table>

                        <p style="${CSS.paragraph}">
                            If that can be answered - a document to send, a name to correct - you can register
                            again once it is sorted out, and the office will look at it afresh.
                        </p>

                        <table role="presentation" style="${CSS.table}">
                            <tr>
                                <td style="${CSS.buttonCell}">
                                    <a href="${safeUrl}" style="${CSS.button}">
                                        Register again
                                    </a>
                                </td>
                            </tr>
                        </table>

                        <p style="${CSS.paragraph}">
                            Nothing else has changed: your email address is still confirmed, and any temple
                            records you had were not touched.
                        </p>

                        <p style="${CSS.signOff}">Regards,</p>
                        <p style="${CSS.signOffLast}">Temple Management System</p>`;

    const text = [
        `Hello ${firstName?.trim() || "there"},`,
        "",
        "Quick Solutions (PVT) Ltd. has reviewed your registration as a Temple Administrator and could not approve it. This is the reason they gave:",
        "",
        reason?.trim() || "No reason was given.",
        "",
        "If that can be answered - a document to send, a name to correct - you can register again once it is sorted out, and the office will look at it afresh.",
        "",
        "Register again:",
        registerUrl,
        "",
        "Nothing else has changed: your email address is still confirmed, and any temple records you had were not touched.",
        "",
        "Regards,",
        "Temple Management System",
        "",
        "---",
        `This message was sent to ${recipientEmail}. Please do not reply to this email.`,
    ].join("\n");

    return {
        subject,
        html: shell(
            subject,
            body,
            `This message was sent to ${safeEmail} because this address was used to register a Temple Administrator account. Please do not reply to this email.`
        ),
        text,
    };
}

/** The short note that follows a confirmed address while the office is still deciding. */
export function awaitingApproval(firstName: string): { subject: string; html: string; text: string } {
    const name = escapeHtml(firstName?.trim() || "there");
    const subject = "Your email address is confirmed";

    const body = `
                        <p style="${CSS.paragraph}">Hello ${name},</p>

                        <p style="${CSS.paragraph}">
                            Your email address has been confirmed. Because this is a Temple Administrator
                            account, Quick Solutions (PVT) Ltd. now reviews the registration before it can be used.
                        </p>

                        <p style="${CSS.paragraph}">
                            You do not have to do anything else. You will get another email as soon as the
                            decision is made, and you can sign in from that point if it is approved.
                        </p>

                        <p style="${CSS.signOff}">Thank you,</p>
                        <p style="${CSS.signOffLast}">Temple Management System</p>`;

    const text = [
        `Hello ${firstName?.trim() || "there"},`,
        "",
        "Your email address has been confirmed. Because this is a Temple Administrator account, Quick Solutions (PVT) Ltd. now reviews the registration before it can be used.",
        "",
        "You do not have to do anything else. You will get another email as soon as the decision is made, and you can sign in from that point if it is approved.",
        "",
        "Thank you,",
        "Temple Management System",
    ].join("\n");

    return {subject, html: shell(subject, body, "Please do not reply to this email."), text};
}