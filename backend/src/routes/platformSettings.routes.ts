import {Router} from "express";
import * as controller from "../controllers/platformSettings.js";
import {auth} from "../middleware/auth.js";

/*
 * Platform settings. Every route that shows or changes a value is behind `auth`, and the
 * controller refuses anyone who is not the Super Administrator - the menu row is only a hint.
 *
 * Rate limits are applied at the mount point in routes.ts, next to the other limits.
 */
const router = Router();

/* Public: language, contacts, password rules - what a signed-out page needs to render. */
router.get("/public", controller.publicSettings);

router.get("/status", auth, controller.status);
router.get("/", auth, controller.get);
router.patch("/", auth, controller.update);

export default router;