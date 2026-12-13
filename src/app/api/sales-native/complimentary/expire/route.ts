import { timingSafeEqual } from 'node:crypto'
import { expireComplimentaryBenefits } from '@/server/sales-native/complimentary-expiration'
import { nativeSalesEnabled } from '@/server/sales-native/release-gate'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  if (!nativeSalesEnabled()) return Response.json({ code: 'NOT_FOUND' }, { status: 404 })
  const configured = process.env.CRON_SECRET ?? ''
  const authorization = request.headers.get('authorization') ?? ''
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : ''
  const expected = Buffer.from(configured), actual = Buffer.from(token)
  if (!configured || expected.length !== actual.length || !timingSafeEqual(expected, actual))
    return Response.json({ code: 'NOT_FOUND' }, { status: 404 })
  try {
    const result = await expireComplimentaryBenefits()
    return Response.json(result, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return Response.json({ code: 'COMPLIMENTARY_EXPIRATION_UNAVAILABLE' }, { status: 503 })
  }
}
