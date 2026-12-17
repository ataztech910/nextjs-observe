import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import type { Board } from '@/api'
import { BlockView, type LayoutControls } from '@/components/boards/block-view'
import { ROW_HEIGHT } from '@/lib/boards'
import { arrangeLayout, COLUMNS, MAX_HEIGHT, MAX_ROW, type Layout } from '../../../../src/boards/layout'

type Handle = 'move' | 'resize'
type SaveLayout = (id: string, layout: Layout, version: number) => Promise<void>
type Gesture = {
  id: string
  kind: Handle
  pointerId: number
  version: number
  startX: number
  startY: number
  column: number
  row: number
  original: Layout
}

const arrows: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

function offset(original: Layout, kind: Handle, dx: number, dy: number): Layout {
  if (kind === 'resize') {
    return { ...original, w: clamp(original.w + dx, 1, COLUMNS - original.x), h: clamp(original.h + dy, 1, MAX_HEIGHT) }
  }
  return { ...original, x: clamp(original.x + dx, 0, COLUMNS - original.w), y: clamp(original.y + dy, 0, MAX_ROW) }
}

export function Grid({
  board, onRemove, onLayout, saving = false,
}: {
  board: Board
  onRemove?: (id: string) => void
  onLayout?: SaveLayout
  saving?: boolean
}) {
  const grid = useRef<HTMLDivElement>(null)
  const gesture = useRef<Gesture | null>(null)
  const committing = useRef(false)
  const [selected, setSelected] = useState<string>()
  const [preview, setPreview] = useState<{ version: number; layouts: Map<string, Layout> }>()
  const [issue, setIssue] = useState('')
  const editing = Boolean(onLayout)
  const ordered = [...board.blocks].sort((a, b) => a.layout.y - b.layout.y || a.layout.x - b.layout.x)

  function cancel() {
    gesture.current = null
    setPreview(undefined)
    setIssue('')
  }

  function pointerLayout(event: PointerEvent<HTMLButtonElement>, active: Gesture): Layout {
    const dx = Math.round((event.pageX - active.startX) / active.column)
    const dy = Math.round((event.pageY - active.startY) / active.row)
    return offset(active.original, active.kind, dx, dy)
  }

  function arrange(id: string, layout: Layout, version: number) {
    if (version !== board.version) {
      setIssue('The board changed. Try moving the block again.')
      return null
    }
    const layouts = arrangeLayout(board.blocks, id, layout)
    setIssue(layouts ? '' : 'There is no space to move the neighboring blocks.')
    return layouts
  }

  async function commit(id: string, layout: Layout, version: number) {
    if (!onLayout || committing.current) return
    const layouts = arrange(id, layout, version)
    if (!layouts?.size) {
      setPreview(undefined)
      return
    }
    committing.current = true
    setPreview({ version, layouts })
    try {
      await onLayout(id, layout, version)
    } catch {
      // The board page reports the server error and reloads the current version.
    } finally {
      committing.current = false
      setPreview(undefined)
    }
  }

  function controls(id: string, original: Layout, kind: Handle): LayoutControls {
    return {
      disabled: saving,
      onClick: () => setSelected(id),
      onFocus: () => setSelected(id),
      onPointerDown(event: PointerEvent<HTMLButtonElement>) {
        if (saving || committing.current || gesture.current || event.button !== 0 || !event.isPrimary || !grid.current) return
        const styles = getComputedStyle(grid.current)
        if (!matchMedia('(min-width: 48rem)').matches) return
        const gap = Number.parseFloat(styles.columnGap)
        gesture.current = {
          id, kind, original, version: board.version, pointerId: event.pointerId,
          startX: event.pageX, startY: event.pageY,
          column: (grid.current.clientWidth + gap) / COLUMNS,
          row: Number.parseFloat(styles.gridAutoRows) + Number.parseFloat(styles.rowGap),
        }
        event.preventDefault()
        event.currentTarget.focus()
        event.currentTarget.setPointerCapture(event.pointerId)
        setSelected(id)
        setIssue('')
      },
      onPointerMove(event: PointerEvent<HTMLButtonElement>) {
        const active = gesture.current
        if (!active || active.pointerId !== event.pointerId) return
        const layouts = arrange(id, pointerLayout(event, active), active.version)
        setPreview(layouts ? { version: active.version, layouts } : undefined)
      },
      onPointerUp(event: PointerEvent<HTMLButtonElement>) {
        const active = gesture.current
        if (!active || active.pointerId !== event.pointerId) return
        gesture.current = null
        void commit(id, pointerLayout(event, active), active.version)
      },
      onPointerCancel: cancel,
      onLostPointerCapture() {
        if (gesture.current) cancel()
      },
      onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
        if (event.key === 'Escape' && gesture.current) {
          cancel()
          return
        }
        const direction = arrows[event.key]
        if (!direction || saving || gesture.current) return
        event.preventDefault()
        void commit(id, offset(original, kind, ...direction), board.version)
      },
    }
  }

  const activePreview = editing && preview?.version === board.version ? preview.layouts : undefined
  return (
    <>
      {editing && issue && <p role="status" className="text-sm text-destructive">{issue}</p>}
      <div ref={grid} className="grid grid-cols-1 gap-3 md:grid-cols-12"
        style={{ gridAutoRows: editing ? ROW_HEIGHT[board.theme.density] : `minmax(${ROW_HEIGHT[board.theme.density]}, auto)` }}
        data-testid="board-grid">
        {ordered.map((block) => {
          const layout = activePreview?.get(block.id)
          return <BlockView key={block.id} board={board} block={layout ? { ...block, layout } : block}
            onRemove={onRemove && (() => onRemove(block.id))}
            editor={editing ? {
              selected: selected === block.id,
              select: () => setSelected(block.id),
              move: controls(block.id, block.layout, 'move'),
              resize: controls(block.id, block.layout, 'resize'),
            } : undefined} />
        })}
      </div>
    </>
  )
}
