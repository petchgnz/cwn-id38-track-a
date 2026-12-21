/**
 * G12 access matrix. Pure functions with no Node-only imports so the same
 * module can be used in middleware, route handlers and server components.
 *
 *   staff     (staff1/U1, staff2/U2): /submit, /results (own unit only)
 *   reviewer  (reviewer1)           : /results (all units + override), /report (+ CSV)
 *   admin     (admin1)              : /telemetry only
 */

export const ROLES = ['staff', 'reviewer', 'admin'] as const;
export type Role = (typeof ROLES)[number];

export interface Principal {
  role: Role;
  /** Unit of a staff user (U1/U2); null for reviewer/admin. */
  unitCode: string | null;
}

export type Action = 'submit' | 'items:read' | 'override' | 'report' | 'telemetry';

export const ACTION_ROLES: Readonly<Record<Action, readonly Role[]>> = {
  submit: ['staff'],
  'items:read': ['staff', 'reviewer'],
  override: ['reviewer'],
  report: ['reviewer'],
  telemetry: ['admin'],
};

export const HOME_PATH: Readonly<Record<Role, string>> = {
  staff: '/submit',
  reviewer: '/results',
  admin: '/telemetry',
};

export const LOGIN_PATH = '/login';

export function isRole(x: unknown): x is Role {
  return typeof x === 'string' && (ROLES as readonly string[]).includes(x);
}

export function can(user: Principal | null | undefined, action: Action): boolean {
  if (!user || !isRole(user.role)) return false;
  if (!ACTION_ROLES[action].includes(user.role)) return false;
  if (user.role === 'staff' && !user.unitCode) return false;
  return true;
}

/**
 * Unit filter for item queries: a unit code for staff (own unit only),
 * null for roles that see every unit. Throws for roles without item access.
 */
export function unitScope(user: Principal): string | null {
  if (!can(user, 'items:read')) throw new Error('forbidden');
  return user.role === 'staff' ? user.unitCode : null;
}

export function canSeeUnit(user: Principal | null | undefined, unitCode: string): boolean {
  if (!user || !can(user, 'items:read')) return false;
  return user.role !== 'staff' || user.unitCode === unitCode;
}

/** Pages the role can open (used for navigation menus). */
export function pagesFor(role: Role): string[] {
  const out: string[] = [];
  if (ACTION_ROLES.submit.includes(role)) out.push('/submit');
  if (ACTION_ROLES['items:read'].includes(role)) out.push('/results');
  if (ACTION_ROLES.report.includes(role)) out.push('/report');
  if (ACTION_ROLES.telemetry.includes(role)) out.push('/telemetry');
  return out;
}

/** What a request path needs. */
export type Requirement =
  | { kind: 'public' }
  | { kind: 'test' } // guarded by X-Test-Key inside the route
  | { kind: 'login' } // any logged-in user
  | { kind: 'action'; action: Action };

function under(path: string, base: string): boolean {
  return path === base || path.startsWith(base + '/');
}

export function requirementFor(method: string, pathname: string): Requirement {
  const m = method.toUpperCase();
  const p = pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;

  if (
    p === '/' ||
    p === LOGIN_PATH ||
    p === '/api/health' ||
    p === '/api/auth/login' ||
    p === '/api/auth/logout' ||
    p === '/favicon.ico' ||
    under(p, '/_next') ||
    /\.(svg|png|jpe?g|gif|ico|css|js|map|txt|webp)$/i.test(p)
  ) {
    return { kind: 'public' };
  }
  if (under(p, '/api/test')) return { kind: 'test' };
  if (p === '/api/auth/me') return { kind: 'login' };

  if (under(p, '/submit') || under(p, '/api/submit')) return { kind: 'action', action: 'submit' };
  if (/^\/api\/items\/[^/]+\/override$/.test(p)) return { kind: 'action', action: 'override' };
  if (under(p, '/api/items')) {
    return m === 'GET' || m === 'HEAD'
      ? { kind: 'action', action: 'items:read' }
      : { kind: 'action', action: 'override' };
  }
  if (under(p, '/results')) return { kind: 'action', action: 'items:read' };
  if (under(p, '/report') || under(p, '/api/report')) return { kind: 'action', action: 'report' };
  if (under(p, '/telemetry') || under(p, '/api/telemetry')) return { kind: 'action', action: 'telemetry' };

  return { kind: 'login' };
}

export function isApiPath(pathname: string): boolean {
  return under(pathname, '/api');
}

export type Decision =
  | { allow: true }
  | { allow: false; status: 401 | 403; redirect: string | null };

/**
 * Page and API level decision (FR-10).
 * - API: 401 when not logged in, 403 when the role lacks the permission.
 * - Page: redirect to /login when not logged in; 403 when logged in without permission.
 */
export function decide(user: Principal | null | undefined, method: string, pathname: string): Decision {
  const req = requirementFor(method, pathname);
  if (req.kind === 'public' || req.kind === 'test') return { allow: true };

  const api = isApiPath(pathname);
  if (!user || !isRole(user.role)) {
    return { allow: false, status: 401, redirect: api ? null : LOGIN_PATH };
  }
  if (req.kind === 'login') return { allow: true };
  if (can(user, req.action)) return { allow: true };
  return { allow: false, status: 403, redirect: null };
}
