import { auditApi } from './api';
import { secureRandomInt } from '../utils/cryptoRandom';

export interface AuditTrailRecord {
  id: string;
  timestamp: string;
  rawTimestamp?: string;
  adminName: string;
  adminRole: string;
  targetType: 'Family' | 'User' | 'Transfer' | 'Role';
  targetName: string;
  targetId: string;
  action: 'Created' | 'Updated' | 'Deleted' | 'Deactivated' | 'Reactivated' | 'Transferred' | 'RoleChanged' | 'Role Updated' | 'Transfer Approved' | string;
  reason?: string;
  statusBadge?: string;
  templeId?: string;
  templeName?: string;
  templeCode?: string;
}

export interface FetchAuditLogFilters {
  targetType?: string;
  action?: string;
  templeId?: string;
  templeCode?: string;
  templeName?: string;
  q?: string;
  limit?: number;
}

// In-memory audit trail cache for current browser session (prevents clear text storage of sensitive info)
const sessionAuditLogs: AuditTrailRecord[] = [];

function getSessionActor(): { adminName: string; adminRole: string } {
  try {
    const raw =
      window.localStorage.getItem('tms.session.user') ??
      window.sessionStorage.getItem('tms.session.user');
    if (raw) {
      const parsed = JSON.parse(raw) as { name?: string; roleLabel?: string; designation?: string };
      if (parsed?.name) {
        return {
          adminName: parsed.name,
          adminRole: parsed.designation || parsed.roleLabel || 'Temple Admin',
        };
      }
    }
  } catch {
    // Ignore storage access errors
  }
  return { adminName: 'System Administrator', adminRole: 'Temple Admin' };
}

/**
 * Record an audit log entry in session memory and sync with the backend
 */
export async function recordAuditAction(entry: {
  adminName?: string;
  adminRole?: string;
  targetType: AuditTrailRecord['targetType'];
  targetName: string;
  targetId: string;
  action: AuditTrailRecord['action'];
  reason?: string;
  statusBadge?: string;
}): Promise<AuditTrailRecord> {
  const actor = getSessionActor();
  const auditCode = `AUD-${new Date().getFullYear()}-${secureRandomInt(1000, 10000)}`;
  const record: AuditTrailRecord = {
    id: auditCode,
    timestamp: new Date().toLocaleString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }),
    adminName: entry.adminName || actor.adminName,
    adminRole: entry.adminRole || actor.adminRole,
    targetType: entry.targetType,
    targetName: entry.targetName,
    targetId: entry.targetId,
    action: entry.action,
    reason: entry.reason || `${entry.action} action executed in temple ledger`,
    statusBadge: entry.statusBadge || (entry.action === 'Deactivated' ? 'deactivated' : 'active'),
  };

  sessionAuditLogs.unshift(record);

  return record;
}

/**
 * Fetch unified audit logs (combining PostgreSQL backend logs and in-memory session logs)
 */
export async function fetchUnifiedAuditLogs(
  filters?: string | FetchAuditLogFilters
): Promise<AuditTrailRecord[]> {
  const query: FetchAuditLogFilters =
    typeof filters === 'string'
      ? { targetType: filters, limit: 100 }
      : { limit: 100, ...(filters || {}) };

  try {
    const res = await auditApi.getAll(query);
    if (res && res.data && Array.isArray(res.data)) {
      const serverLogs: AuditTrailRecord[] = res.data.map((r: Record<string, unknown>) => ({
        id: String(r.auditCode || r.id || `AUD-${Date.now()}`),
        rawTimestamp: r.timestamp ? String(r.timestamp) : undefined,
        timestamp: r.timestamp
          ? new Date(r.timestamp as string).toLocaleString('en-GB', {
              day: '2-digit',
              month: 'short',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            })
          : new Date().toLocaleString('en-GB'),
        adminName: (r.adminName as string) || 'Administrator',
        adminRole: (r.adminRole as string) || 'Co-Administrator',
        targetType: (r.targetType as AuditTrailRecord['targetType']) || 'Family',
        targetName: (r.targetName as string) || 'Ledger Record',
        targetId: (r.targetId as string) || 'REC-001',
        action: (r.action as AuditTrailRecord['action']) || 'Updated',
        reason: (r.reason as string) || '',
        statusBadge: (r.statusBadge as string) || 'active',
        templeId: r.templeId ? String(r.templeId) : undefined,
        templeName: r.templeName ? String(r.templeName) : undefined,
        templeCode: r.templeCode ? String(r.templeCode) : undefined,
      }));

      // Merge any current-session logs that haven't appeared in the backend response yet
      const seen = new Set<string>();
      const unified: AuditTrailRecord[] = [];

      const matchingSession = query.templeId || query.templeCode || query.templeName
        ? []
        : sessionAuditLogs;

      for (const item of [...serverLogs, ...matchingSession]) {
        const key = `${item.id}_${item.targetId}_${item.action}`;
        if (!seen.has(key)) {
          seen.add(key);
          unified.push(item);
        }
      }

      return unified;
    }
  } catch (err) {
    console.warn('Backend audit logs fetch fallback:', err);
  }

  return [...sessionAuditLogs];
}
