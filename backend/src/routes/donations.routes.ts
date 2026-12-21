import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import pool from "../config/database.js";
import { auth } from "../middleware/auth.js";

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

//GET all donations - temple-isolated
router.get("/", auth, async (req, res) => {
    try {
        const user = (req as any).user;
        let result;
        if (user.role === "super-admin") {
            result = await pool.query("SELECT * FROM donations ORDER BY created_at DESC");
        } else if (user.temple_id) {
            result = await pool.query(
                "SELECT * FROM donations WHERE temple_id = $1 ORDER BY created_at DESC",
                [user.temple_id]
            );
        } else {
            // No temple - user sees only their own donations
            result = await pool.query(
                "SELECT * FROM donations WHERE donor_user_id = $1 ORDER BY created_at DESC",
                [user.ID]
            );
        }
        res.json(result.rows);
    } catch (error) {
        console.error(error);
        res.status(5000).json({ error: "Failed to fetch donations" });
    }
});

//POST new donation - ALWAYS starts as pending
router.post("/", async (req, res) => {
  try {
    const { temple_id, donor_name, donor_phone, amount, purpose, payment_method, message, bank_reference, transaction_ref } = req.body;

    if (!temple_id) {
      return res.status(400).json({ error: "temple_id is required" });
    }

    if (!donor_name || !amount || !purpose || !payment_method) {
      return res.status(400).json({ error: "Missing required fields" });
    }

    const result = await pool.query(
      `INSERT INTO donations (temple_id, donor_name, donor_phone, amount, purpose, payment_method, message, bank_reference, transaction_ref, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'pending')
       RETURNING *`,
      [temple_id, donor_name, donor_phone, amount, purpose, payment_method, message, bank_reference || transaction_ref || null, transaction_ref || bank_reference || null]
    );

    res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Failed to create dnation" });
  }
});

// PATCH confirm donation — templeAdmin / superAdmin only
router.patch(
  "/:id/confirm",
  auth, async (req, res) => {
    try {
        const user = (req as any).user;
        if (!user || (user.role !== "temple-admin" && user.role !== "super-admin")) {
            return res.status(403).json({ error: "Forbidden" });
        }
        const result = await pool.query(
        `UPDATE donations SET status = 'confirmed' WHERE id = $1 RETURNING *`,
        [req.params.id]
      );
          if (result.rows.length === 0) {
        return res.status(404).json({ error: "Donation not found" });
      }
      res.json(result.rows[0]);
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: "Failed to confirm donation" });
    }
  });


export default router;