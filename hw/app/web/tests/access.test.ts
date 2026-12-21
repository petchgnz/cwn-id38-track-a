import { describe, expect, it } from 'vitest';
import { can, canSeeUnit, decide, unitScope, type Principal } from '@/lib/access';

const staff1: Principal = { role: 'staff', unitCode: 'U1' };
const staff2: Principal = { role: 'staff', unitCode: 'U2' };
const reviewer1: Principal = { role: 'reviewer', unitCode: null };
const admin1: Principal = { role: 'admin', unitCode: null };

describe('G12 access matrix', () => {
  it('actions', () => {
    expect(can(staff1, 'submit')).toBe(true);
    expect(can(admin1, 'submit')).toBe(false);
    expect(can(reviewer1, 'submit')).toBe(false);
    expect(can(reviewer1, 'override')).toBe(true);
    expect(can(staff1, 'override')).toBe(false);
    expect(can(admin1, 'override')).toBe(false);
    expect(can(reviewer1, 'report')).toBe(true);
    expect(can(staff1, 'report')).toBe(false);
    expect(can(admin1, 'telemetry')).toBe(true);
    expect(can(staff1, 'telemetry')).toBe(false);
    expect(can(reviewer1, 'telemetry')).toBe(false);
    expect(can(null, 'items:read')).toBe(false);
  });

  it('unit scope: staff own unit, reviewer all', () => {
    expect(unitScope(staff2)).toBe('U2');
    expect(unitScope(reviewer1)).toBeNull();
    expect(() => unitScope(admin1)).toThrow();
    expect(canSeeUnit(staff2, 'U1')).toBe(false);
    expect(canSeeUnit(staff2, 'U2')).toBe(true);
    expect(canSeeUnit(reviewer1, 'U1')).toBe(true);
    expect(canSeeUnit(admin1, 'U1')).toBe(false);
  });

  it('pages', () => {
    expect(decide(staff1, 'GET', '/telemetry')).toMatchObject({ allow: false, status: 403 });
    expect(decide(staff1, 'GET', '/report')).toMatchObject({ allow: false });
    expect(decide(staff2, 'GET', '/results')).toEqual({ allow: true });
    expect(decide(admin1, 'GET', '/telemetry')).toEqual({ allow: true });
    expect(decide(admin1, 'GET', '/results')).toMatchObject({ allow: false });
    expect(decide(admin1, 'GET', '/submit')).toMatchObject({ allow: false });
    expect(decide(reviewer1, 'GET', '/report')).toEqual({ allow: true });
    expect(decide(null, 'GET', '/results')).toEqual({ allow: false, status: 401, redirect: '/login' });
    expect(decide(null, 'GET', '/login')).toEqual({ allow: true });
  });

  it('APIs', () => {
    expect(decide(admin1, 'POST', '/api/submit')).toEqual({ allow: false, status: 403, redirect: null });
    expect(decide(null, 'POST', '/api/submit')).toEqual({ allow: false, status: 401, redirect: null });
    expect(decide(staff1, 'POST', '/api/items/abc/override')).toMatchObject({ status: 403 });
    expect(decide(admin1, 'POST', '/api/items/abc/override')).toMatchObject({ status: 403 });
    expect(decide(reviewer1, 'POST', '/api/items/abc/override')).toEqual({ allow: true });
    expect(decide(reviewer1, 'GET', '/api/report/csv')).toEqual({ allow: true });
    expect(decide(staff1, 'GET', '/api/report/csv')).toMatchObject({ status: 403 });
    expect(decide(staff1, 'GET', '/api/telemetry')).toMatchObject({ status: 403 });
    expect(decide(staff1, 'GET', '/api/items')).toEqual({ allow: true });
    expect(decide(null, 'GET', '/api/health')).toEqual({ allow: true });
    expect(decide(null, 'POST', '/api/test/reset')).toEqual({ allow: true });
    expect(decide(null, 'GET', '/api/auth/me')).toMatchObject({ status: 401 });
  });
});
