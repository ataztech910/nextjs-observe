import { GripVertical } from 'lucide-react'
import { useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { GridLayout, noCompactor, useContainerWidth, verticalCompactor, type Layout as GridPositions } from 'react-grid-layout'
import { cloneLayout, moveElement } from 'react-grid-layout/core'
import 'react-grid-layout/css/styles.css'
import type { Board } from '@/api'
import { BlockView } from '@/components/boards/block-view'
import { Button } from '@/components/ui/button'
import { ROW_HEIGHT } from '@/lib/boards'
import { COLUMNS, MAX_HEIGHT, MAX_ROW, sameLayout, type Layout } from '../../../../src/boards/layout'
import './board-layout-editor.css'

type Position = { id: string; layout: Layout }
type Gesture = { version: number; layout: GridPositions }

function samePositions(before: GridPositions, after: GridPositions): boolean {
  return before.length === after.length && after.every((item) => {
    const original = before.find(({ i }) => i === item.i)
    return original !== undefined && sameLayout(original, item)
  })
}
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
  const { width, containerRef, mounted } = useContainerWidth({ measureBeforeMount: true })
  const [reset, setReset] = useState(0)
  const [selected, setSelected] = useState<string>()
  const gesture = useRef<Gesture | null>(null)
  const savingLayout = useRef(false)
  const layout = useMemo(() => board.blocks.map(({ id, layout }) => ({ i: id, ...layout, maxH: MAX_HEIGHT })), [board.blocks])
  const compactor = useMemo(() => ({
    ...verticalCompactor,
    compact(next: GridPositions, columns: number) {
      // GridLayout calls compact on mount and when syncing props, before the user moves anything.
      const current = gesture.current
      return current && !samePositions(current.layout, next)
        ? verticalCompactor.compact(next, columns)
        : noCompactor.compact(next, columns)
    },
  }), [])
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize)
  const rowHeight = parseFloat(ROW_HEIGHT[board.theme.density]) * rem
  const gap = 0.75 * rem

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
    const next = cloneLayout(layout)
    const item = next.find((item) => item.i === id)
    if (!item) return
    if (event.shiftKey) {
      const w = clamp(item.w + dx, 1, COLUMNS - item.x)
      const h = clamp(item.h + dy, 1, MAX_HEIGHT)
      if (item.w === w && item.h === h) return
      item.w = w
      item.h = h
      void save(verticalCompactor.compact(next, COLUMNS), board.version)
    } else {
      const x = clamp(item.x + dx, 0, COLUMNS - item.w)
      const y = clamp(item.y + dy, 0, MAX_ROW)
      if (item.x === x && item.y === y) return
      void save(verticalCompactor.compact(moveElement(next, item, x, y, true, false, 'vertical', COLUMNS), COLUMNS), board.version)
    }
  }

  function start(current: GridPositions, old: { i: string } | null) {
    gesture.current = { version: board.version, layout: cloneLayout(current) }
    if (old) setSelected(old.i)
  }

  function stop(next: GridPositions) {
    const current = gesture.current
    gesture.current = null
    if (current && !samePositions(current.layout, next)) void save(next, current.version)
  }

  return (
    <div ref={containerRef} className="min-w-0" data-testid="board-grid">
      {mounted && (
        <GridLayout key={reset} width={width} layout={layout} compactor={compactor}
          gridConfig={{ cols: COLUMNS, rowHeight, margin: [gap, gap], containerPadding: [0, 0], maxRows: MAX_ROW + MAX_HEIGHT }}
          dragConfig={{ enabled: !saving, handle: '.board-move-handle' }}
          resizeConfig={{ enabled: !saving, handles: ['se'] }}
          placeholderProps={{ 'aria-hidden': true }}
          onDragStart={start} onResizeStart={start}
          onDragStop={stop} onResizeStop={stop}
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
