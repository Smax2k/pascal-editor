import { handleMintPascalRequest } from '@mint/pascal-plugin/server'
import { resolvePublicUrl } from '@/lib/public-url'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// Mint n'a enregistré que https://editor.pascal.app et les adresses locales
// http://localhost:3002 / http://127.0.0.1:3002 pour le client mint_pascal.
// En accès direct local, l'origine OAuth doit être celle du navigateur ; en
// accès public, PASCAL_PUBLIC_URL reste utilisée (callback à faire enregistrer
// par Mint auprès de hello@mint.gg).
function origineMint(request: Request): string {
  const entetes = request.headers
  const hote = (entetes.get('x-forwarded-host') ?? entetes.get('host') ?? '')
    .split(',')[0]
    ?.trim()
    .toLowerCase()
  const proto = (entetes.get('x-forwarded-proto') ?? new URL(request.url).protocol.replace(':', ''))
    .split(',')[0]
    ?.trim()
    .toLowerCase()
  if (proto === 'http' && (hote === 'localhost:3002' || hote === '127.0.0.1:3002'))
    return `http://${hote}`
  return resolvePublicUrl(request)
}

const route = (request: Request) =>
  handleMintPascalRequest(request, { origin: origineMint(request) })

export { route as GET, route as POST }
