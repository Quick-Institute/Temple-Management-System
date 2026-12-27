import {Router} from "express";
import {rateLimit} from "express-rate-limit";
import {auth, identify} from "../middleware/auth.js";
import {
    acceptIncomingTransfer,
    checkDuplicate,
    createFamily,
    deleteFamily,
    getFamilies,
    getFamilyById,
    getIncomingTransfers,
    getMyFamily,
    getTempleQr,
    listMyTransfers,
    rejectIncomingTransfer,
    transferFamily,
    transferMyFamily,
    updateFamily,
    updateFamilyStatus,
    updateMyFamily,
} from "../controllers/family.controller.js";

const router = Router();

const familyLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 300,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        message: "Too many requests to family service. Please try again later.",
    },
});

router.use(familyLimiter);

// Real-time duplicate check (FR-37) - must be before /:id
router.get("/check-duplicate", checkDuplicate);

// QR Onboarding flyer data (FR-33)
router.get("/temple-qr/:code", getTempleQr);

/*
 * Incoming inter-temple transfer queue (must be before /:id).
 *
 * These three used to be public: anybody who could spell a temple code could read another temple's
 * incoming families, and the accept/reject writes had no token at all. They now carry `auth`, and the
 * controllers scope the reads to the caller's own temples and check the "families" module before a
 * destination temple decides anything.
 */
router.get("/incoming-transfers", auth, getIncomingTransfers);
router.post("/incoming-transfers/:transferId/accept", auth, acceptIncomingTransfer);
router.post("/incoming-transfers/:transferId/reject", auth, rejectIncomingTransfer);

// Self-service My Family endpoints for authenticated family-user (must be before /:id)
router.get("/my-family", auth, getMyFamily);
router.put("/my-family", auth, updateMyFamily);

/*
 * Self-service temple transfer (BRULE-13, AC-17.13.5-13). The family moves itself: the server
 * validates the destination, updates the association, keeps the account and its history, and records
 * the change - no administrator approves it. `GET .../transfers` is the family's own history.
 */
router.get("/my-family/transfers", auth, listMyTransfers);
router.post("/my-family/transfer", auth, transferMyFamily);

/*
 * Family CRUD & Operations. Reading or editing a family's record - a national identity number, an
 * address, a phone number - now needs a token (§10.2.7, §19.4); before this, all of it was reachable
 * signed out.
 *
 * `POST /` is the exception, and deliberately so: it is the destination of a temple's printed QR
 * code, and the person scanning it has no account yet. It stays mounted behind `identify`, which
 * only *tells* the controller who is acting when a token happens to be present. What keeps the QR
 * route honest is the temple the record is filed under - the code carried by the link, resolved
 * against the temple register - and the duplicate check in the controller.
 *
 * The other public reads above (`check-duplicate` for the registration form, `temple-qr` for the
 * flyer) stay public for the same reason.
 */
router.get("/", auth, getFamilies);
router.get("/:id", auth, getFamilyById);
router.post("/", identify, createFamily);
router.put("/:id", auth, updateFamily);
router.patch("/:id/status", auth, updateFamilyStatus);
router.post("/:id/transfer", auth, transferFamily);
router.delete("/:id", auth, deleteFamily);

export default router;