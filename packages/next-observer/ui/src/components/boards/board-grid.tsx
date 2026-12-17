import type { CSSProperties } from 'react'
import type { Board } from '@/api'
import { BlockView } from '@/components/boards/block-view'
import { ROW_HEIGHT } from '@/lib/boards'

export function Grid({ board, onRemove }: { board: Board; onRemove?: (id: string) => void }) {
  // Phones stack the cards; on wider screens the saved positions are shown on the 12-column grid.
  return (
    <div className="grid auto-rows-[minmax(var(--board-row),auto)] grid-cols-1 gap-3 md:auto-rows-[var(--board-row)] md:grid-cols-12"
      style={{ '--board-row': ROW_HEIGHT[board.theme.density] } as CSSProperties}
      data-testid="board-grid">
      {[...board.blocks].sort((a, b) => a.layout.y - b.layout.y || a.layout.x - b.layout.x).map((block) => (
        <BlockView key={block.id} board={board} block={block} onRemove={onRemove && (() => onRemove(block.id))} />
      ))}
    </div>
  )
}
