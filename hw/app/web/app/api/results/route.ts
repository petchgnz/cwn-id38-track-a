/** GET /api/results — alias of GET /api/items (same G12 scope). */
import type { NextRequest } from 'next/server';
import { GET as itemsGET } from '../items/route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  return itemsGET(req);
}
