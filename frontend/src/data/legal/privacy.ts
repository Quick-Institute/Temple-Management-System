import type {LegalDocSet} from './types'

export const privacyDoc: LegalDocSet = {
    en: {
        title: 'Privacy Policy',
        subtitle: 'How personal information is collected, used and protected in the Temple Management System - role-based access, separation between temples, notification channels, donation records and the choices you have, in the shared deployment running today.',
        updated: '17 November 2026',
        sections: [
            {
                id: 'scope',
                title: 'Scope of this policy',
                blocks: [
                    {
                        kind: 'p',
                        text: 'This Privacy Policy explains how personal information is handled in the **Temple Management System**, provided by **Quick Solutions (PVT) Ltd** to Buddhist temples in Sri Lanka. In the intended production model each temple runs on its own domain; the deployment in use today is a single shared one, and "Separation between temples" explains what that means in practice.',
                    },
                    {
                        kind: 'p',
                        text: 'Each temple decides what it records about its community and is responsible for that information. Quick Solutions provides and maintains the platform. Where those two roles differ, this policy says so.',
                    },
                ],
            },
            {
                id: 'what-we-collect',
                title: 'What is collected',
                blocks: [
                    {
                        kind: 'p',
                        text: '**Account information** - first and last name, email address, mobile number, NIC number where you give it, password (stored only as a bcrypt hash), role, account status, and the preferences you save in Settings.',
                    },
                    {
                        kind: 'p',
                        text: '**Temple information** - temple name, register code and unique system identifier, address, village, district, postal code, contact details, authorised representatives, registration status and the temple\u2019s QR code.',
                    },
                    {
                        kind: 'p',
                        text: '**Community records** - family registration details, Dana bookings and the names attached to each session, temple-transfer requests and their outcome, cash donation entries (donor name, phone number if given, amount, purpose and message), announcements, event records, and community ideas or suggestions you submit.',
                    },
                    {
                        kind: 'p',
                        text: '**Technical information** - when a sign-in or a session token was issued. The System sets no advertising or analytics trackers and builds no device or browser profile.',
                    },
                    {
                        kind: 'p',
                        text: '**Audit records** - who changed what, in which temple and when: registration status, role assignments, permission changes, administrative actions and approved temple transfers.',
                    },
                    {
                        kind: 'p',
                        text: '**Read state** - which announcements and notices you have opened in the bell, so that the unread count is right when you come back.',
                    },
                ],
            },
            {
                id: 'why',
                title: 'Why it is used',
                blocks: [
                    {
                        kind: 'list',
                        items: [
                            'to create, authenticate and secure accounts, and to recover access when it is lost;',
                            'to register and approve temples, and to keep temple profiles current;',
                            'to operate family registration through temple QR codes, and to record temple-transfer requests that the temple then decides;',
                            'to run Dana slots and bookings, including capacity limits and booking statuses;',
                            'to record donations made at the temple - the current version takes no online payment;',
                            'to show notices about bookings, approvals, events and announcements in the app, and to send the email notices the deployment is set up for;',
                            'to produce the reports and audit records that authorised users are entitled to;',
                            'to keep the platform secure, prevent misuse and diagnose faults.',
                        ],
                    },
                    {
                        kind: 'p',
                        text: 'Only the information necessary for an approved purpose is collected. It is not used for advertising, and no profile is built for marketing.',
                    },
                ],
            },
            {
                id: 'legal-basis',
                title: 'Basis for processing',
                blocks: [
                    {
                        kind: 'p',
                        text: 'Information is processed because it is needed to provide the service a temple has asked for, to meet the temple\u2019s legitimate administrative needs for its religious, charitable and community activities, because you have asked us to act on your registration request, or because the law requires a record to be kept - for example, records of donations received by a temple.',
                    },
                    {
                        kind: 'p',
                        text: 'Where consent is the basis - optional email notices, or photographs of children - it may be withdrawn at any time without affecting earlier processing.',
                    },
                ],
            },
            {
                id: 'visibility',
                title: 'Who can see what',
                blocks: [
                    {
                        kind: 'p',
                        text: 'Access follows role and temple. Temple-level users are restricted to their own temple\u2019s records, and access is enforced on the server, not only by what the interface shows.',
                    },
                    {
                        kind: 'table',
                        head: [
                            'Record',
                            'Temple Admin',
                            'Co-Administrator',
                            'Committee / religious representative',
                            'Family user',
                        ],
                        rows: [
                            ['Name, NIC, email, phone', 'Own temple', 'Only where explicitly authorised', 'If permitted', 'Own record'],
                            ['Dana bookings and session names', 'Own temple', 'Only where explicitly authorised', 'If permitted', 'Own household'],
                            ['Temple transfer requests', 'Own temple - approves or rejects', 'Only where explicitly authorised', 'If permitted', 'Own requests'],
                            ['Donation entries', 'Own temple', 'Only where explicitly authorised', 'If permitted', 'Own donations'],
                            ['Announcements and events', 'Publish and manage', 'Only where explicitly authorised', 'If permitted', 'View permitted'],
                            ['Audit records', 'Own temple', 'Only where explicitly authorised', 'No access by default', 'No access'],
                        ],
                    },
                    {
                        kind: 'p',
                        text: '**A Co-Administrator gets nothing from the title itself.** Access is limited to the modules and levels the Temple Admin has actually assigned - contact details, Dana bookings, announcements and events included. Where nothing has been assigned, nothing is shown, and the restriction is applied on the server rather than only by hiding screens.',
                    },
                    {
                        kind: 'p',
                        text: 'The **Super Administrator** does not automatically receive unrestricted access to family, donation or temple records. Any such access is limited to an authorised operational purpose - for example investigating a fault or misuse - and is recorded in the audit history.',
                    },
                ],
            },
            {
                id: 'temple-separation',
                title: 'Separation between temples',
                blocks: [
                    {
                        kind: 'p',
                        text: 'Users of one temple cannot view, edit, delete or manage another temple\u2019s private information without explicit authorisation, and the separation is enforced by the backend rather than by the interface alone.',
                    },
                    {
                        kind: 'p',
                        text: 'In the current shared demonstration deployment, every temple\u2019s records sit in one central database behind one domain, and the separation between them is applied on every request by server-side temple checks and by the role and permission matrix. Separate installations - each on its own domain with its own database - are the intended production arrangement; they are not part of the demonstration.',
                    },
                    {
                        kind: 'p',
                        text: 'Public information - such as a temple\u2019s name and contact details - is distinguished from private and restricted information throughout the System.',
                    },
                ],
            },
            {
                id: 'provider-access',
                title: 'Provider access after handover',
                blocks: [
                    {
                        kind: 'p',
                        text: 'After the System is handed over, Quick Solutions\u2019 access to a temple\u2019s sensitive information follows the principle of least privilege and is limited to approved support work. The provider does not have unrestricted routine access to temple records.',
                    },
                    {
                        kind: 'p',
                        text: 'Support access, where needed, is documented and limited to the purpose for which it was granted.',
                    },
                ],
            },
            {
                id: 'notifications',
                title: 'Notifications',
                blocks: [
                    {
                        kind: 'p',
                        text: 'Notices about bookings, approvals, events and announcements appear in the **in-app bell**. Where the deployment has outgoing email configured and your email address is verified, notices such as event reminders are also emailed to you.',
                    },
                    {
                        kind: 'p',
                        text: '**No SMS, no WhatsApp message and no push notification is sent**, and your mobile number is not passed to a messaging provider. The System asks for no push permission, because it sends no push messages.',
                    },
                    {
                        kind: 'p',
                        text: 'Settings records your email preferences with your account, so they follow you to another browser. Email leaves the System through a third-party mail service and may occasionally be delayed or fail. If you want email notices stopped altogether, tell your temple\u2019s Temple Admin, or close the account.',
                    },
                ],
            },
            {
                id: 'children',
                title: 'Children and Daham Pasal',
                blocks: [
                    {
                        kind: 'p',
                        text: 'The current version of the System has **no Daham Pasal module**, and creating an account asks for no information about children.',
                    },
                    {
                        kind: 'p',
                        text: 'Where a temple does keep a child\u2019s details - a name on a family registration, a guardian\u2019s contact for an activity - that is the temple\u2019s record, made with a guardian\u2019s consent and visible only to authorised users of that temple. Photographs or details of children are published only with a guardian\u2019s permission. If a Daham Pasal module is released, this section will be updated before it is enabled.',
                    },
                ],
            },
            {
                id: 'payments',
                title: 'Donations and payments',
                blocks: [
                    {
                        kind: 'p',
                        text: '**No payment gateway is connected.** The System collects no card or bank details, and it never processes, verifies or confirms a payment.',
                    },
                    {
                        kind: 'p',
                        text: 'The donation page records a cash offering that has already been handed to the temple - donor name, phone number if given, amount, purpose and message. No payment provider receives your information, because no payment is taken here.',
                    },
                    {
                        kind: 'p',
                        text: 'Donation entries are kept with the temple\u2019s records, so that a question about an offering, or a reconciliation of the temple\u2019s accounts, can be answered. If a gateway is added later, this policy will be updated before it is enabled.',
                    },
                ],
            },
            {
                id: 'sharing',
                title: 'Sharing',
                blocks: [
                    {
                        kind: 'p',
                        text: 'Personal information is not sold. It is shared only with the temple you are associated with (and, once a transfer is approved, the destination temple), with the service providers who host the platform or carry its email, who may use it only for that purpose, and with authorities where the law requires it. No payment provider receives your information, because the System takes no online payments.',
                    },
                ],
            },
            {
                id: 'retention',
                title: 'How long information is kept',
                blocks: [
                    {
                        kind: 'list',
                        items: [
                            '**Active accounts** - for as long as you are associated with the temple.',
                            '**Closed accounts** - personal details are reduced or removed within a reasonable period, while the temple\u2019s registration, booking, donation, transfer and audit records are retained for its records.',
                            '**Donation entries** - kept with the temple\u2019s accounts for as long as its accounting practice requires.',
                            '**Audit and technical records** - kept as long as needed for accountability, security and fault-finding, then deleted.',
                        ],
                    },
                ],
            },
            {
                id: 'security',
                title: 'How information is protected',
                blocks: [
                    {
                        kind: 'p',
                        text: 'Access requires authentication, and authorisation is enforced by the backend. Passwords are stored as bcrypt hashes and never in plain text. Sessions use time-limited tokens, traffic is encrypted in transit, temple data is separated by server-side checks, and administrative actions are written to the audit history.',
                    },
                    {
                        kind: 'p',
                        text: 'Backups and recovery: the current shared deployment is backed up centrally by the operator of that deployment.',
                    },
                    {
                        kind: 'p',
                        text: 'No system is entirely secure. If a breach affects your information, the affected temple and the users concerned will be informed as soon as practicable, and in any event as required by applicable law.',
                    },
                ],
            },
            {
                id: 'rights',
                title: 'Your rights',
                blocks: [
                    {kind: 'p', text: 'You may ask your temple to:'},
                    {
                        kind: 'list',
                        items: [
                            'show you the information held about you, and correct anything that is wrong;',
                            'give you a copy of your own account information and booking history;',
                            'close your account and remove details that need not be retained;',
                            'stop optional notifications, and record that consent has been withdrawn;',
                            'explain how a decision about your registration, booking or transfer was made.',
                        ],
                    },
                    {
                        kind: 'p',
                        text: 'Requests are handled by the temple\u2019s Temple Admin or Co-Administrator; platform-level matters can be raised with Quick Solutions (PVT) Ltd at `contact@inquicksolutions.com` or `+94 11 727 5300`.',
                    },
                ],
            },
            {
                id: 'language',
                title: 'Language and accessibility',
                blocks: [
                    {
                        kind: 'p',
                        text: 'The System supports Sinhala and English, and this policy is published in both. The interface is designed to be usable across desktop, tablet and mobile screens and by users with different levels of digital experience.',
                    },
                ],
            },
            {
                id: 'changes',
                title: 'Changes to this policy',
                blocks: [
                    {
                        kind: 'p',
                        text: 'This policy may be updated as the System develops. The effective date above will change, and material changes will be announced in the dashboard before they take effect. This text was last reviewed on 17 November 2026 against the System as it stands.',
                    },
                ],
            },
        ],
    },

    si: {
        title: 'පෞද්ගලිකත්ව ප්‍රතිපත්තිය',
        subtitle: 'විහාර කළමනාකරණ පද්ධතියේ පෞද්ගලික තොරතුරු රැස් කරන, භාවිත කරන සහ ආරක්ෂා කරන ආකාරය - භූමිකාව අනුව ප්‍රවේශය, විහාර අතර වෙන්වීම, දැනුම්දීම් මාර්ග, පරිත්‍යාග වාර්තා සහ ඔබට ඇති තේරීම් - අද භාවිතයේ ඇති පොදු ස්ථාපනය තුළ.',
        updated: '2026 නොවැම්බර් 17',
        sections: [
            {
                id: 'scope',
                title: 'මෙම ප්‍රතිපත්තියේ විෂය පථය',
                blocks: [
                    {
                        kind: 'p',
                        text: 'මෙම පෞද්ගලිකත්ව ප්‍රතිපත්තිය පැහැදිලි කරන්නේ **Quick Solutions (PVT) Ltd** විසින් ශ්‍රී ලංකාවේ බෞද්ධ විහාරස්ථාන සඳහා සපයන **විහාර කළමනාකරණ පද්ධතියේ** පෞද්ගලික තොරතුරු හසුරුවන ආකාරයයි. සැලසුම් කර ඇති නිෂ්පාදන ආකෘතියේදී සෑම විහාරයක්ම ක්‍රියාත්මක වන්නේ තමන්ගේම වෙබ් ලිපිනයක් මතය; අද භාවිතයේ ඇත්තේ එක් පොදු ස්ථාපනයක් පමණක් වන අතර, එයින් අදහස් වන්නේ කුමක්ද යන්න "විහාර අතර වෙන්වීම" කොටසේ පැහැදිලි කර ඇත.',
                    },
                    {
                        kind: 'p',
                        text: 'සෑම විහාරයක්ම තම ප්‍රජාව ගැන සටහන් කරන දේ තීරණය කරන අතර එම තොරතුරු සඳහා වගකිව යුතුය. Quick Solutions වේදිකාව සපයා නඩත්තු කරයි. මෙම භූමිකා දෙක වෙනස් වන තැන එය මෙම ප්‍රතිපත්තියේ සඳහන් වේ.',
                    },
                ],
            },
            {
                id: 'what-we-collect',
                title: 'රැස් කරන තොරතුරු',
                blocks: [
                    {
                        kind: 'p',
                        text: '**ගිණුම් තොරතුරු** - පළමු සහ අවසන් නම, ඊමේල් ලිපිනය, ජංගම දුරකථන අංකය, ඔබ ලබා දෙන්නේ නම් ජාතික හැඳුනුම්පත් අංකය, මුරපදය (bcrypt හැෂ් ලෙස පමණක් ගබඩා වේ), භූමිකාව, ගිණුමේ තත්ත්වය සහ සැකසුම්වල ඔබ සුරකින මනාප.',
                    },
                    {
                        kind: 'p',
                        text: '**විහාර තොරතුරු** - විහාරයේ නම, ලියාපදිංචි කේතය සහ පද්ධති හැඳුනුම, ලිපිනය, ගම, දිස්ත්‍රික්කය, තැපැල් කේතය, සම්බන්ධතා තොරතුරු, බලයලත් නියෝජිතයන්, ලියාපදිංචි තත්ත්වය සහ විහාරයේ QR කේතය.',
                    },
                    {
                        kind: 'p',
                        text: '**ප්‍රජා වාර්තා** - පවුල් ලියාපදිංචි තොරතුරු, දාන වේලාවන් සහ ඒවාට සම්බන්ධ නම්, විහාර මාරු කිරීමේ ඉල්ලීම් සහ ඒවායේ ප්‍රතිඵලය, මුදල් පරිත්‍යාග සටහන් (පිරිනමන්නාගේ නම, ලබා දුන්නේ නම් දුරකථන අංකය, මුදල, අරමුණ සහ පණිවිඩය), නිවේදන, උත්සව වාර්තා, සහ ඔබ ඉදිරිපත් කරන අදහස් හෝ යෝජනා.',
                    },
                    {
                        kind: 'p',
                        text: '**තාක්ෂණික තොරතුරු** - පුරනය වීමක් හෝ සැසි ටෝකනයක් නිකුත් කළ වේලාව. පද්ධතිය දැන්වීම් හෝ විශ්ලේෂණ ට්‍රැකර් භාවිත නොකරන අතර උපාංග හෝ බ්‍රව්සර් පැතිකඩක් නිර්මාණය නොකරයි.',
                    },
                    {
                        kind: 'p',
                        text: '**විගණන වාර්තා** - කවුද, කුමන විහාරයේ, කුමක්, කවදාද වෙනස් කළේ යන්න: ලියාපදිංචි තත්ත්වය, භූමිකා පැවරීම්, අවසර වෙනස්කම්, පරිපාලන ක්‍රියා සහ අනුමත විහාර මාරු කිරීම්.',
                    },
                    {
                        kind: 'p',
                        text: '**කියවීමේ තත්ත්වය** - සීනුවේ ඔබ විවෘත කළ නිවේදන සහ දැනුම්දීම්; ඔබ නැවත පැමිණි විට නොකියවූ ගණන නිවැරදි වීමට.',
                    },
                ],
            },
            {
                id: 'why',
                title: 'භාවිත කරන අරමුණු',
                blocks: [
                    {
                        kind: 'list',
                        items: [
                            'ගිණුම් සෑදීමට, සත්‍යාපනයට සහ ආරක්ෂා කිරීමට, අහිමි වූ විට ප්‍රවේශය නැවත ලබා ගැනීමට;',
                            'විහාර ලියාපදිංචි කිරීමට සහ අනුමත කිරීමට, විහාර පැතිකඩ යාවත්කාලීනව තබා ගැනීමට;',
                            'විහාර QR කේත හරහා පවුල් ලියාපදිංචිය ක්‍රියාත්මක කිරීමට, සහ විහාරය පසුව තීරණය කරන විහාර මාරු කිරීමේ ඉල්ලීම් සටහන් කිරීමට;',
                            'ධාරිතා සීමා සහ වෙන් කිරීම් තත්ත්ව ඇතුළුව දාන වේලාවන් සහ වෙන් කිරීම් ක්‍රියාත්මක කිරීමට;',
                            'විහාරයට ලැබුණු පරිත්‍යාග සටහන් කිරීමට - වර්තමාන අනුවාදය අන්තර්ජාලයෙන් ගෙවීමක් ලබා නොගනී;',
                            'වෙන් කිරීම්, අනුමැතීන්, උත්සව සහ නිවේදන පිළිබඳ දැනුම්දීම් ඇප් තුළ පෙන්වීමට, සහ ස්ථාපනය සකසා ඇති ඊමේල් දැනුම්දීම් යැවීමට;',
                            'බලයලත් පරිශීලකයින්ට හිමි වාර්තා සහ විගණන වාර්තා නිපදවීමට;',
                            'වේදිකාව ආරක්ෂිතව තබා ගැනීමට, අනිසි භාවිතය වැළැක්වීමට සහ දෝෂ හඳුනා ගැනීමට.',
                        ],
                    },
                    {
                        kind: 'p',
                        text: 'අනුමත අරමුණකට අවශ්‍ය තොරතුරු පමණක් රැස් කෙරේ. ඒවා දැන්වීම් සඳහා භාවිත නොකරන අතර අලෙවිකරණය සඳහා පැතිකඩක් නිර්මාණය නොකෙරේ.',
                    },
                ],
            },
            {
                id: 'legal-basis',
                title: 'සැකසීමට පදනම',
                blocks: [
                    {
                        kind: 'p',
                        text: 'තොරතුරු සකසනු ලබන්නේ විහාරයක් ඉල්ලා ඇති සේවාව සැපයීමට, එම විහාරයේ ආගමික, පරිත්‍යාගශීලී සහ ප්‍රජා ක්‍රියාකාරකම් සඳහා ඇති නීත්‍යානුකූල පරිපාලන අවශ්‍යතා සපුරාලීමට, ඔබ ඔබේ ලියාපදිංචි ඉල්ලීම මත ක්‍රියා කරන ලෙස අපෙන් ඉල්ලා ඇති බැවින්, නැතහොත් නීතිය වාර්තාවක් තබා ගැනීම ඉල්ලා සිටින බැවින් - උදාහරණයක් ලෙස විහාරයකට ලැබුණු පරිත්‍යාග වාර්තා - ය.',
                    },
                    {
                        kind: 'p',
                        text: 'එකඟතාව පදනම වන තැන - අවශ්‍ය නම් පමණක් යවන ඊමේල් දැනුම්දීම් හෝ ළමුන්ගේ ඡායාරූප - එය කලින් සිදු වූ සැකසීමට බලපෑමක් නොමැතිව ඕනෑම වේලාවක ඉල්ලා අස්කර ගත හැක.',
                    },
                ],
            },
            {
                id: 'visibility',
                title: 'කවුරුන් කුමක් දකින්නේද',
                blocks: [
                    {
                        kind: 'p',
                        text: 'ප්‍රවේශය භූමිකාව සහ විහාරය අනුව තීරණය වේ. විහාර මට්ටමේ පරිශීලකයින් තම විහාරයේ වාර්තාවලට පමණක් සීමා වන අතර, ප්‍රවේශය බලාත්මක වන්නේ අතුරුමුහුණත පෙන්වන දේ මත පමණක් නොව සේවාදායකයේය.',
                    },
                    {
                        kind: 'table',
                        head: [
                            'වාර්තාව',
                            'විහාර පාලක',
                            'සහ-පරිපාලක',
                            'කාරක සභා / ආගමික නියෝජිත',
                            'පවුල් පරිශීලක',
                        ],
                        rows: [
                            ['නම, ජා.හැ., ඊමේල්, දුරකථන', 'තම විහාරය', 'පැහැදිලිව බලයලත් විට පමණි', 'අවසර ඇත්නම්', 'තම වාර්තාව'],
                            ['දාන වෙන් කිරීම් සහ සැසි නම්', 'තම විහාරය', 'පැහැදිලිව බලයලත් විට පමණි', 'අවසර ඇත්නම්', 'තම ගෘහය'],
                            ['විහාර මාරු කිරීමේ ඉල්ලීම්', 'තම විහාරය - අනුමත හෝ ප්‍රතික්ෂේප', 'පැහැදිලිව බලයලත් විට පමණි', 'අවසර ඇත්නම්', 'තම ඉල්ලීම්'],
                            ['පරිත්‍යාග සටහන්', 'තම විහාරය', 'පැහැදිලිව බලයලත් විට පමණි', 'අවසර ඇත්නම්', 'තම පරිත්‍යාග'],
                            ['නිවේදන සහ උත්සව', 'ප්‍රකාශ කිරීම සහ කළමනාකරණය', 'පැහැදිලිව බලයලත් විට පමණි', 'අවසර ඇත්නම්', 'අවසර දුන් දේ බැලීම'],
                            ['විගණන වාර්තා', 'තම විහාරය', 'පැහැදිලිව බලයලත් විට පමණි', 'පෙරනිමියෙන් ප්‍රවේශයක් නැත', 'ප්‍රවේශයක් නැත'],
                        ],
                    },
                    {
                        kind: 'p',
                        text: '**සහ-පරිපාලක තනතුරෙන්ම කිසිදු ප්‍රවේශයක් නොලැබේ.** ප්‍රවේශය සීමා වන්නේ විහාර පාලක ඇත්ත වශයෙන්ම පවරා ඇති මොඩියුල සහ මට්ටම්වලටය - සම්බන්ධතා තොරතුරු, දාන වෙන් කිරීම්, නිවේදන සහ උත්සව ඇතුළුව. කිසිවක් පවරා නොමැති නම් කිසිවක් නොපෙන්වයි; සීමාව තිර පමණක් සඟවා නොව සේවාදායකයේ බලාත්මක කෙරේ.',
                    },
                    {
                        kind: 'p',
                        text: '**ප්‍රධාන පරිපාලකට** පවුල්, පරිත්‍යාග හෝ විහාර වාර්තා සඳහා ස්වයංක්‍රීයව නිදහස් ප්‍රවේශයක් නොලැබේ. එවැනි ප්‍රවේශයක් බලයලත් මෙහෙයුම් අරමුණකට පමණක් - උදාහරණයක් ලෙස දෝෂයක් හෝ අනිසි භාවිතයක් පරීක්ෂා කිරීමට - සීමා වන අතර විගණන ඉතිහාසයේ සටහන් වේ.',
                    },
                ],
            },
            {
                id: 'temple-separation',
                title: 'විහාර අතර වෙන්වීම',
                blocks: [
                    {
                        kind: 'p',
                        text: 'එක් විහාරයක පරිශීලකයින්ට පැහැදිලි බලයක් නොමැතිව වෙනත් විහාරයක පෞද්ගලික තොරතුරු බැලීමට, සංස්කරණය කිරීමට, මකා දැමීමට හෝ කළමනාකරණය කිරීමට නොහැක; මෙම වෙන්වීම බලාත්මක වන්නේ අතුරුමුහුණතෙන් පමණක් නොව පසුතලයෙනි.',
                    },
                    {
                        kind: 'p',
                        text: 'අද භාවිතයේ ඇති පොදු ආදර්ශන ස්ථාපනයේදී සෑම විහාරයකම වාර්තා එකම වෙබ් ලිපිනය පිටුපස එකම මධ්‍යම දත්ත සමුදායක පවතින අතර, ඒවා අතර වෙන්වීම සෑම ඉල්ලීමකදීම සේවාදායකයේ විහාර පරීක්ෂා සහ භූමිකා-අවසර න්‍යාසය මගින් යොදනු ලැබේ. එක් එක් විහාරයට තමන්ගේම වෙබ් ලිපිනයක් සහ තමන්ගේම දත්ත සමුදායක් සහිත වෙන වෙනම ස්ථාපන සැලසුම් කර ඇති නිෂ්පාදන ආකෘතියයි; ඒවා ආදර්ශනයේ කොටසක් නොවේ.',
                    },
                    {
                        kind: 'p',
                        text: 'විහාරයක නම සහ සම්බන්ධතා තොරතුරු වැනි පොදු තොරතුරු, පෞද්ගලික හා සීමිත තොරතුරුවලින් පද්ධතිය පුරාම වෙන් කර ඇත.',
                    },
                ],
            },
            {
                id: 'provider-access',
                title: 'භාරදීමෙන් පසු සපයන්නාගේ ප්‍රවේශය',
                blocks: [
                    {
                        kind: 'p',
                        text: 'පද්ධතිය භාරදීමෙන් පසු, විහාරයක සංවේදී තොරතුරු සඳහා Quick Solutions හි ප්‍රවේශය අවම වරප්‍රසාද මූලධර්මය අනුව ක්‍රියා කරන අතර අනුමත සහාය කටයුතු වලට පමණක් සීමා වේ. සපයන්නාට විහාර වාර්තා සඳහා දෛනික අසීමිත ප්‍රවේශයක් නොමැත.',
                    },
                    {
                        kind: 'p',
                        text: 'අවශ්‍ය විටෙක සහාය ප්‍රවේශය ලේඛනගත කරනු ලබන අතර එය ලබා දුන් අරමුණට පමණක් සීමා වේ.',
                    },
                ],
            },
            {
                id: 'notifications',
                title: 'දැනුම්දීම්',
                blocks: [
                    {
                        kind: 'p',
                        text: 'වෙන් කිරීම්, අනුමැතීන්, උත්සව සහ නිවේදන පිළිබඳ දැනුම්දීම් **ඇප්-ඇතුළත සීනුවේ** දිස්වේ. ස්ථාපනයට පිටතට ඊමේල් යැවීම සකසා ඇති අතර ඔබේ ඊමේල් ලිපිනය තහවුරු කර ඇත්නම්, උත්සව සිහිකැඳවීම් වැනි දැනුම්දීම් ඔබට ඊමේල් මගින්ද යවනු ලැබේ.',
                    },
                    {
                        kind: 'p',
                        text: '**SMS, WhatsApp පණිවිඩ හෝ push දැනුම්දීම් කිසිවක් නොයැවේ**; ඔබේ දුරකථන අංකය පණිවිඩ සේවා සපයන්නෙකුට ලබා නොදේ. පද්ධතිය push දැනුම්දීම් නොයවන බැවින් ඒ සඳහා අවසරයක්ද ඉල්ලන්නේ නැත.',
                    },
                    {
                        kind: 'p',
                        text: 'සැකසුම් ඔබේ ඊමේල් මනාප ගිණුම සමඟ සටහන් කරයි, එබැවින් ඔබ වෙනත් බ්‍රව්සරයකට ගියත් ඒවා රැඳේ. ඊමේල් පද්ධතියෙන් පිටව යන්නේ තෙවන පාර්ශවීය තැපැල් සේවාවක් හරහා බැවින් සමහර විට ප්‍රමාද විය හැක හෝ අසාර්ථක විය හැක. ඊමේල් දැනුම්දීම් සම්පූර්ණයෙන්ම නැවැත්වීමට අවශ්‍ය නම් ඔබේ විහාර පාලකට කියන්න, නැතහොත් ගිණුම වසා දමන්න.',
                    },
                ],
            },
            {
                id: 'children',
                title: 'ළමුන් සහ දහම් පාසල',
                blocks: [
                    {
                        kind: 'p',
                        text: 'වර්තමාන අනුවාදයේ **දහම් පාසල් මොඩියුලයක් නොමැත**; ගිණුමක් සෑදීමේදී ළමුන් පිළිබඳ තොරතුරු කිසිවක් ඉල්ලා නොසිටී.',
                    },
                    {
                        kind: 'p',
                        text: 'විහාරයක් ළමයෙකුගේ විස්තර තබා ගන්නේ නම් - පවුල් ලියාපදිංචියේ නමක්, ක්‍රියාකාරකමකට භාරකරුගේ සම්බන්ධතාවක් - එය විහාරයේ වාර්තාවක් වන අතර භාරකරුගේ එකඟතාව මත සටහන් වී එම විහාරයේ බලයලත් පරිශීලකයින්ට පමණක් දිස්වේ. ළමුන්ගේ ඡායාරූප හෝ විස්තර ප්‍රකාශයට පත් කරන්නේ භාරකරුගේ අවසරය සහිතව පමණි. දහම් පාසල් මොඩියුලයක් නිකුත් වන්නේ නම්, එය සක්‍රීය කිරීමට පෙර මෙම කොටස යාවත්කාලීන කරනු ඇත.',
                    },
                ],
            },
            {
                id: 'payments',
                title: 'පරිත්‍යාග සහ ගෙවීම්',
                blocks: [
                    {
                        kind: 'p',
                        text: '**ගෙවීම් ද්වාරයක් සම්බන්ධ කර නැත.** පද්ධතිය කාඩ්පත් හෝ බැංකු විස්තර රැස් නොකරන අතර, කිසිදු ගෙවීමක් සකසන්නේ, තහවුරු කරන්නේ හෝ අනුමත කරන්නේ නැත.',
                    },
                    {
                        kind: 'p',
                        text: 'පරිත්‍යාග පිටුව සටහන් කරන්නේ විහාරයට දැනටමත් පිරිනමා ඇති මුදල් පිරිනැමීමක් - පිරිනමන්නාගේ නම, ලබා දුන්නේ නම් දුරකථන අංකය, මුදල, අරමුණ සහ පණිවිඩය. මෙහි ගෙවීමක් නොගන්නා බැවින් කිසිදු ගෙවීම් සපයන්නෙකුට ඔබේ තොරතුරු ලැබෙන්නේ නැත.',
                    },
                    {
                        kind: 'p',
                        text: 'පරිත්‍යාගයක් ගැන ප්‍රශ්නයකට පිළිතුරු දීමට හෝ විහාරයේ ගිණුම් සමතුලිත කිරීමට හැකි වන පරිදි පරිත්‍යාග සටහන් විහාරයේ වාර්තා සමඟ තබා ගැනේ. පසුව ගෙවීම් ද්වාරයක් එකතු කරන්නේ නම්, එය සක්‍රීය කිරීමට පෙර මෙම ප්‍රතිපත්තිය යාවත්කාලීන කරනු ඇත.',
                    },
                ],
            },
            {
                id: 'sharing',
                title: 'බෙදා ගැනීම',
                blocks: [
                    {
                        kind: 'p',
                        text: 'පෞද්ගලික තොරතුරු විකුණනු නොලැබේ. ඒවා බෙදා ගන්නේ ඔබ සම්බන්ධ වී ඇති විහාරය සමඟ (මාරු කිරීමක් අනුමත වූ පසු ගමනාන්ත විහාරය සමඟද), වේදිකාව සත්කාරකත්වය දරන හෝ එහි ඊමේල් ගෙන යන සේවා සපයන්නන් සමඟ - ඔවුන්ට එය එම අරමුණට පමණක් භාවිත කළ හැක - සහ නීතිය ඉල්ලා සිටින තැන බලධාරීන් සමඟ පමණි. පද්ධතිය අන්තර්ජාල ගෙවීම් නොගන්නා බැවින් කිසිදු ගෙවීම් සපයන්නෙකුට ඔබේ තොරතුරු ලැබෙන්නේ නැත.',
                    },
                ],
            },
            {
                id: 'retention',
                title: 'තොරතුරු කොපමණ කලක් තබා ගනීද',
                blocks: [
                    {
                        kind: 'list',
                        items: [
                            '**ක්‍රියාකාරී ගිණුම්** - ඔබ විහාරය සමඟ සම්බන්ධව සිටින තාක් කල්.',
                            '**වසා දැමූ ගිණුම්** - පෞද්ගලික විස්තර සාධාරණ කාලයක් තුළ අඩු කර හෝ ඉවත් කරන අතර, විහාරයේ ලියාපදිංචි, වෙන් කිරීම්, පරිත්‍යාග, මාරු කිරීම් සහ විගණන වාර්තා එහි වාර්තා ලෙස රඳවා ගනී.',
                            '**පරිත්‍යාග සටහන්** - විහාරයේ ගිණුම්කරණ පිළිවෙත අවශ්‍ය කරන තාක් කල් එහි ගිණුම් සමඟ තබා ගනී.',
                            '**විගණන සහ තාක්ෂණික වාර්තා** - වගකීම, ආරක්ෂාව සහ දෝෂ හඳුනා ගැනීම සඳහා අවශ්‍ය තාක් කල් තබා ගෙන පසුව මකා දමයි.',
                        ],
                    },
                ],
            },
            {
                id: 'security',
                title: 'තොරතුරු ආරක්ෂා කරන ආකාරය',
                blocks: [
                    {
                        kind: 'p',
                        text: 'ප්‍රවේශයට සත්‍යාපනය අවශ්‍ය වන අතර, බලය පැවරීම බලාත්මක කරන්නේ පසුතලයයි. මුරපද bcrypt හැෂ් ලෙස ගබඩා වන අතර කිසි විටෙකත් සරල පෙළ ලෙස නොවේ. සැසි සඳහා කාල-සීමිත ටෝකන භාවිත වේ, සන්නිවේදනය ගමන් කරන අතරතුර සංකේතනය වේ, විහාර දත්ත සේවාදායක පරීක්ෂා මගින් වෙන් කර ඇත, පරිපාලන ක්‍රියා විගණන ඉතිහාසයේ සටහන් වේ.',
                    },
                    {
                        kind: 'p',
                        text: 'උපස්ථ සහ ප්‍රතිසාධනය: වර්තමාන පොදු ස්ථාපනය එම ස්ථාපනයේ ක්‍රියාකරු විසින් මධ්‍යගතව උපස්ථ කරනු ලැබේ.',
                    },
                    {
                        kind: 'p',
                        text: 'කිසිදු පද්ධතියක් සම්පූර්ණයෙන්ම ආරක්ෂිත නොවේ. ඔබේ තොරතුරුවලට බලපාන උල්ලංඝනයක් සිදු වුවහොත්, අදාළ විහාරයට සහ අදාළ පරිශීලකයින්ට හැකි ඉක්මනින්, සහ අදාළ නීතිය ඉල්ලා සිටින ඕනෑම අවස්ථාවක, දැනුම් දෙනු ලැබේ.',
                    },
                ],
            },
            {
                id: 'rights',
                title: 'ඔබේ අයිතිවාසිකම්',
                blocks: [
                    {kind: 'p', text: 'ඔබට ඔබේ විහාරයෙන් මේවා ඉල්ලා සිටිය හැක:'},
                    {
                        kind: 'list',
                        items: [
                            'ඔබ පිළිබඳ තබා ඇති තොරතුරු ඔබට පෙන්වීමට, සහ වැරදි දේ නිවැරදි කිරීමට;',
                            'ඔබේම ගිණුම් තොරතුරු සහ වෙන් කිරීම් ඉතිහාසයේ පිටපතක් ලබා දීමට;',
                            'ඔබේ ගිණුම වසා දමා රඳවා ගැනීමට අවශ්‍ය නොවන විස්තර ඉවත් කිරීමට;',
                            'අවශ්‍ය නොවන දැනුම්දීම් නවත්වා, අවසරය ඉවත් කළ බව සටහන් කිරීමට;',
                            'ඔබේ ලියාපදිංචිය, වෙන් කිරීම හෝ මාරු කිරීම සම්බන්ධ තීරණයක් ගත් ආකාරය පැහැදිලි කිරීමට.',
                        ],
                    },
                    {
                        kind: 'p',
                        text: 'ඉල්ලීම් හසුරුවන්නේ විහාරයේ විහාර පාලක හෝ සහ-පරිපාලක විසිනි; වේදිකා මට්ටමේ කරුණු `contact@inquicksolutions.com` හෝ `+94 11 727 5300` හරහා Quick Solutions (PVT) Ltd වෙත යොමු කළ හැක.',
                    },
                ],
            },
            {
                id: 'language',
                title: 'භාෂාව සහ ප්‍රවේශ්‍යතාව',
                blocks: [
                    {
                        kind: 'p',
                        text: 'පද්ධතිය සිංහල සහ ඉංග්‍රීසි භාෂා සඳහා සහාය දක්වන අතර මෙම ප්‍රතිපත්තිය භාෂා දෙකෙන්ම ප්‍රකාශිතය. අතුරුමුහුණත නිර්මාණය කර ඇත්තේ ඩෙස්ක්ටොප්, ටැබ්ලට් සහ ජංගම තිර සඳහා මෙන්ම විවිධ ඩිජිටල් අත්දැකීම් මට්ටම් සහිත පරිශීලකයින්ට භාවිත කළ හැකි වන පරිදිය.',
                    },
                ],
            },
            {
                id: 'changes',
                title: 'මෙම ප්‍රතිපත්තියේ වෙනස්කම්',
                blocks: [
                    {
                        kind: 'p',
                        text: 'පද්ධතිය වර්ධනය වන විට මෙම ප්‍රතිපත්තිය යාවත්කාලීන විය හැක. ඉහත බලපැවැත්වීමේ දිනය වෙනස් වන අතර, වැදගත් වෙනස්කම් බලාත්මක වීමට පෙර උපකරණ පුවරුවේ දැනුම් දෙනු ලැබේ. මෙම පෙළ අවසන් වරට 2026 නොවැම්බර් 17 දින පද්ධතියේ වර්තමාන තත්ත්වය සමඟ සසඳා සමාලෝචනය කරන ලදී.',
                    },
                ],
            },
        ],
    },
}