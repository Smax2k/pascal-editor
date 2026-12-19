import { NextResponse } from 'next/server'
import { catalogueBibliotheque } from '@/lib/bibliotheque'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export function GET() {
  let objets: Awaited<ReturnType<typeof catalogueBibliotheque>> = []
  try {
    objets = catalogueBibliotheque()
  } catch {
    objets = []
  }
  return NextResponse.json({ version: 1, objets }, { headers: { 'Cache-Control': 'no-store' } })
}
