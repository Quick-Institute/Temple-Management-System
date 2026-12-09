import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import pool from "../config/database.js";

const router = Router();

const donationLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 300,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        message: "Too many requests to donation service. Please try again later.",
    },
});

/*
 * The limiter is registered with router.use, so it runs before every route
 * below. These handlers perform database access, so throttling must happen
 * before the queries run (CodeQL: js/missing-rate-limiting).
 */
router.use(donationLimiter);

//GET all donations
router.get("/", async (req, res) => {
    try {
        const result = await pool.query(
            "SELECT * FROM donations ORDER BY created_at DESC"
        );
        res.json(result.rows);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Failed to fetch donations" });
    }
});

//POST new donation
router.post("/", async (req, res) => {
    try {
        const { donor_name, donor_phone, amount, purpose, payment_method, message } = req.body;

        if (!donor_name || !amount || !purpose || !payment_method) {
            return res.status(400).json({ error: "Missing required fields" });
        }

        const result = await pool.query(
            `INSERT INTO donations (donor_name, donor_phone, amount, purpose, payment_method, message)
            VALUES ($1, $2, $3, $4, $5, $6)
            RETURNING *`,
            [donor_name, donor_phone, amount, purpose, payment_method, message]
        );

        res.status(201).json(result.rows[0]);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Failed to create dnation" });
    }
});

export default router;