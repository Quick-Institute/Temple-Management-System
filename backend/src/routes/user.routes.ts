import {Router} from "express";
import {rateLimit} from "express-rate-limit";
import {auth} from "../middleware/auth.js";
import {
    createUser,
    deleteUser,
    getUserById,
    getUsers,
    updateUser,
    updateUserStatus,
} from "../controllers/user.controller.js";

const router = Router();

const userLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 300,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        message: "Too many requests to user service. Please try again later.",
    },
});

router.use(userLimiter);
/* User records are private to the platform administrator or an authorized temple administrator. */
router.use(auth);

router.get("/", getUsers);
router.get("/:id", getUserById);
router.post("/", createUser);
router.put("/:id", updateUser);
router.patch("/:id/status", updateUserStatus);
router.delete("/:id", deleteUser);

export default router;
