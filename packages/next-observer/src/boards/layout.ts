export const COLUMNS = 12
export const MAX_ROW = 200
export const MAX_HEIGHT = 24

export type Layout = { x: number; y: number; w: number; h: number }
type PositionedBlock = { id: string; layout: Layout }

export function overlaps(a: Layout, b: Layout): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
}

export function sameLayout(a: Layout, b: Layout): boolean {
  return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h
}

/** Give the edited block its requested spot. Move only the neighbors it covers, right first and then down. */
export function arrangeLayout(
  blocks: readonly PositionedBlock[], id: string, layout: Layout,
): Map<string, Layout> | null {
  const active = blocks.find((block) => block.id === id)
  if (!active) return null
  const changes = new Map<string, Layout>()
  if (sameLayout(active.layout, layout)) return changes

  const occupied = [layout]
  const displaced: PositionedBlock[] = []
  for (const block of blocks) {
    if (block.id === id) continue
    if (overlaps(block.layout, layout)) displaced.push(block)
    else occupied.push(block.layout)
  }

  changes.set(id, layout)
  displaced.sort((a, b) => a.layout.y - b.layout.y || a.layout.x - b.layout.x)
  for (const block of displaced) {
    const next = findSpace(block.layout, occupied)
    if (!next) return null
    changes.set(block.id, next)
    occupied.push(next)
  }
  return changes
}

function findSpace(original: Layout, occupied: Layout[]): Layout | null {
  const fits = (candidate: Layout) => occupied.every((layout) => !overlaps(candidate, layout))
  for (let x = original.x + 1; x + original.w <= COLUMNS; x++) {
    const candidate = { ...original, x }
    if (fits(candidate)) return candidate
  }
  for (let y = original.y + 1; y <= MAX_ROW; y++) {
    const candidate = { ...original, y }
    if (fits(candidate)) return candidate
  }
  return null
}
