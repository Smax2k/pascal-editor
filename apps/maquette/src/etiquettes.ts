type Point = { x: number; y: number; w: number; h: number }
type Cadre = { left: number; top: number; right: number; bottom: number }

// Conserver la position exacte du point. Essayer d'abord une inscription
// horizontale, puis l'autre côté, le dessus, le dessous et les diagonales.
export function placerEtiquettes(points: Point[], width: number, height: number, zones: Cadre[]) {
  const obstacles = [
    ...zones,
    ...points.map(({ x, y }) => ({ left: x - 5, right: x + 5, top: y - 5, bottom: y + 5 })),
  ]
  return points.map(({ x, y, w, h }) => {
    if (w + 6 > width || h + 6 > height) return null
    // Au bord, faire glisser le texte le long de l'écran. Un second
    // passage laisse un peu plus de place aux cotes très rapprochées.
    for (const marge of [7, 12]) {
      const gauche = -w - marge,
        haut = -h - marge
      for (const [dx, dy] of [
        [marge, -h / 2],
        [gauche, -h / 2],
        [-w / 2, haut],
        [-w / 2, marge],
        [marge, haut],
        [gauche, haut],
        [marge, marge],
        [gauche, marge],
      ]) {
        const left = Math.max(3, Math.min(width - 3 - w, Math.round(x + dx)))
        const top = Math.max(3, Math.min(height - 3 - h, Math.round(y + dy)))
        const right = left + w
        const bottom = top + h
        if (
          obstacles.some(
            (r) =>
              left < r.right + 2 && right > r.left - 2 && top < r.bottom + 2 && bottom > r.top - 2,
          )
        )
          continue
        obstacles.push({ left, right, top, bottom })
        return { x: left - x, y: top - y }
      }
    }
    return null
  })
}
