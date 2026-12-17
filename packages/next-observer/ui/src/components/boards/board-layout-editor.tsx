import { GripVertical } from 'lucide-react'
import { useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { GridLayout, useContainerWidth, verticalCompactor, type Layout as GridPositions } from 'react-grid-layout'
import { cloneLayout, moveElement } from 'react-grid-layout/core'
import 'react-grid-layout/css/styles.css'
import type { Board } from '@/api'
import { BlockView } from '@/components/boards/block-view'
import { Button } from '@/components/ui/button'
import { ROW_HEIGHT } from '@/lib/boards'
import { COLUMNS, MAX_HEIGHT, MAX_ROW, type Layout } from '../../../../src/boards/layout'
import './board-layout-editor.css'

type Position = { id: string; layout: Layout }
const directions: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))

export function BoardLayoutEditor({
  board, saving, onSave,
}: {
  board: Board
  saving: boolean
  onSave: (positions: Position[], version: number) => Promise<void>
}) {
  const { width, containerRef, mounted } = useContainerWidth()
  const [reset, setReset] = useState(0)
  const [selected, setSelected] = useState<string>()
  const startedAt = useRef(board.version)
  const savingLayout = useRef(false)
  const layout = useMemo(() => board.blocks.map(({ id, layout }) => ({ i: id, ...layout, maxH: MAX_HEIGHT })), [board.blocks])
  const rowHeight = parseFloat(ROW_HEIGHT[board.theme.density]) * parseFloat(getComputedStyle(document.documentElement).fontSize)

  async function save(next: GridPositions, version: number) {
    if (saving || savingLayout.current) return
    savingLayout.current = true
    try {
      await onSave(next.map(({ i: id, x, y, w, h }) => ({ id, layout: { x, y, w, h } })), version)
    } catch {
      // The board page reports the server error. Reset the editor to the server's layout.
      setReset((previous) => previous + 1)
    } finally {
      savingLayout.current = false
    }
  }

  function adjust(event: KeyboardEvent, id: string) {
    const direction = directions[event.key]
    if (!direction || saving) return
    event.preventDefault()
    const [dx, dy] = direction
    const next = cloneLayout(verticalCompactor.compact(layout, COLUMNS))
    const item = next.find((item) => item.i === id)
    if (!item) return
    if (event.shiftKey) {
      item.w = clamp(item.w + dx, 1, COLUMNS - item.x)
      item.h = clamp(item.h + dy, 1, MAX_HEIGHT)
      void save(verticalCompactor.compact(next, COLUMNS), board.version)
    } else {
      const x = clamp(item.x + dx, 0, COLUMNS - item.w)
      const y = clamp(item.y + dy, 0, MAX_ROW)
      void save(verticalCompactor.compact(moveElement(next, item, x, y, true, false, 'vertical', COLUMNS), COLUMNS), board.version)
    }
  }

  function start(_: GridPositions, old: { i: string } | null) {
    startedAt.current = board.version
    if (old) setSelected(old.i)
  }

  return (
    <div ref={containerRef} className="min-w-0" data-testid="board-grid">
      {mounted && (
        <GridLayout key={reset} width={width} layout={layout} compactor={verticalCompactor}
          gridConfig={{ cols: COLUMNS, rowHeight, margin: [12, 12], containerPadding: [0, 0], maxRows: MAX_ROW + MAX_HEIGHT }}
          dragConfig={{ enabled: !saving, handle: '.board-move-handle' }}
          resizeConfig={{ enabled: !saving, handles: ['se'] }}
          placeholderProps={{ 'aria-hidden': true }}
          onDragStart={start} onResizeStart={start}
          onDragStop={(next) => void save(next, startedAt.current)}
          onResizeStop={(next) => void save(next, startedAt.current)}
          className="observer-layout-editor">
          {board.blocks.map((block) => (
            <div key={block.id} data-selected={selected === block.id} onClick={() => setSelected(block.id)}>
              <BlockView board={board} block={block} editorHandle={
                <Button type="button" variant="ghost" size="icon-xs"
                  className="board-move-handle shrink-0 touch-none cursor-grab active:cursor-grabbing"
                  aria-label={`Move ${block.title}`} title="Drag or use arrows. Hold Shift to resize."
                  aria-pressed={selected === block.id} disabled={saving}
                  onFocus={() => setSelected(block.id)} onKeyDown={(event) => adjust(event, block.id)}>
                  <GripVertical aria-hidden />
                </Button>
              } />
            </div>
          ))}
        </GridLayout>
      )}
    </div>
  )
}
