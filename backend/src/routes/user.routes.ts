import {Router} from "express";
import {rateLimit} from "express-rate-limit";
import {identify} from "../middleware/auth.js";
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
/* Knows the caller when a token is sent, so a Super Administrator can be told apart from the rest. */
router.use(identify);

router.get("/", getUsers);
router.get("/:id", getUserById);
router.post("/", createUser);
router.put("/:id", updateUser);
router.patch("/:id/status", updateUserStatus);
router.delete("/:id", deleteUser);

export default router;