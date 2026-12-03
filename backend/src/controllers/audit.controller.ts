import { Request, Response } from "express";
import pool from "../config/database.js";

// GET /api/audit-logs - List audit trail records (FR-14)
export async function getAuditLogs(req: Request, res: Response) {
  try {
    const { targetType, action, templeId, templeCode, templeName, q, limit = 100 } = req.query;

    let queryText = `
      SELECT 
        a."id",
        a."auditCode",
        a."templeId",
        t."name" as "templeName",
        t."code" as "templeCode",
        a."adminName",
        a."adminRole",
        a."targetType",
        a."targetName",
        a."targetId",
        a."action",
        a."reason",
        a."statusBadge",
        a."timestamp"
      FROM audit_logs a
      LEFT JOIN temples t ON a."templeId" = t."id"
      WHERE 1=1
    `;

    const queryParams: unknown[] = [];

    if (targetType && typeof targetType === "string" && targetType !== "all") {
      queryParams.push(targetType);
      queryText += ` AND LOWER(a."targetType") = LOWER($${queryParams.length})`;
    }

    if (action && typeof action === "string" && action !== "all") {
      queryParams.push(action);
      queryText += ` AND LOWER(a."action") = LOWER($${queryParams.length})`;
    }

    const cleanId = typeof templeId === "string" ? templeId.trim() : "";
    const cleanCode = typeof templeCode === "string" ? templeCode.trim() : "";
    const cleanName = typeof templeName === "string" ? templeName.trim() : "";

    if (cleanId || cleanCode || cleanName) {
      const templeConds: string[] = [];
      if (cleanId) {
        queryParams.push(cleanId);
        templeConds.push(`a."templeId" = $${queryParams.length}`);
      }
      if (cleanCode) {
        queryParams.push(cleanCode);
        templeConds.push(`LOWER(COALESCE(t."code", '')) = LOWER($${queryParams.length})`);
      }
      if (cleanName) {
        queryParams.push(cleanName);
        templeConds.push(`LOWER(COALESCE(t."name", '')) = LOWER($${queryParams.length})`);
      }
      queryText += ` AND (${templeConds.join(" OR ")})`;
    }

    if (q && typeof q === "string" && q.trim() !== "") {
      queryParams.push(`%${q.trim().toLowerCase()}%`);
      const idx = queryParams.length;
      queryText += ` AND (
        LOWER(COALESCE(a."auditCode", '')) LIKE $${idx} OR
        LOWER(COALESCE(a."adminName", '')) LIKE $${idx} OR
        LOWER(COALESCE(a."adminRole", '')) LIKE $${idx} OR
        LOWER(COALESCE(a."targetName", '')) LIKE $${idx} OR
        LOWER(COALESCE(a."targetId", '')) LIKE $${idx} OR
        LOWER(COALESCE(a."action", '')) LIKE $${idx} OR
        LOWER(COALESCE(a."reason", '')) LIKE $${idx} OR
        LOWER(COALESCE(t."name", '')) LIKE $${idx}
      )`;
    }

    const parsedLimit = Math.min(Math.max(Number(limit) || 100, 1), 500);
    queryText += ` ORDER BY a."timestamp" DESC LIMIT $${queryParams.length + 1}`;
    queryParams.push(parsedLimit);

    const result = await pool.query(queryText, queryParams);

    res.json({
      success: true,
      count: result.rows.length,
      data: result.rows,
    });
  } catch (error) {
    console.error("Error fetching audit logs:", error);
    res.status(500).json({ success: false, message: "Internal server error fetching audit logs" });
  }
}

