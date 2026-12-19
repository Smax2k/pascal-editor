import { lireFichierBibliotheque } from '@/lib/bibliotheque'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string; fichier: string }> },
) {
  const { id, fichier } = await params
  const lu = lireFichierBibliotheque(id, fichier)
  if (!lu) return new Response('Ressource introuvable', { status: 404 })
  return new Response(lu.octets as BodyInit, {
    headers: {
      'Content-Type': lu.type,
      'Content-Length': String(lu.octets.length),
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
