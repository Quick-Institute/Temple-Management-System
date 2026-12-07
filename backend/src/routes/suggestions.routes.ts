import { Router } from "express";
import pool from "../config/database.js";

const router = Router();

//GET all suggestions
router.get("/", async (req, res) => {
    try {
        const result = await pool.query(
            "SELECT * FROM suggestions ORDER BY created_at DESC"
        );
        res.json(result.rows);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Failed to fetch suggestions"});
    }
});

//POST new suggestions
router.post("/", async (req, res) => {
    try {
        const { name, email, category, text, anonymous } = req.body;

        if (!category || !text) {
            return res.status(400).json({ error: "Missing required fields" });
        }

        const finalName = anonymous ? "Anonymous" : name;
        const finalEmail = anonymous ? "" : (email || "");

        const result = await pool.query(
            `INSERT INTO suggestions (name, email, category, suggestion_text, is_anonymous, status)
            VALUES ($1, $2, $3, $4, $5, 'pending')
            RETURNING *`,
            [finalName, finalEmail, category, text, anonymous || false]
        );

        res.status(201).json(result.rows[0]);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Failed to create suggestion" });
    }
});

//PATCH update suggestion status 
router.patch('/:id/status', async (req, res) => {
    try {
        const { id } = req.params;
        const { status } = req.body;

        if (!['pending', 'approved', 'rejected'].includes(status)) {
            return res.status(400).json({ error: 'Invalid status' });
        }
        const result = await pool.query(
            'UPDATE suggestions SET status = $1 WHERE  id = $2 RETURNING *',
            [status, id]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Suggestion not found' });
        }

        res.json(result.rows[0]);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Failed to update suggestion status' });
    }
});

export default router;