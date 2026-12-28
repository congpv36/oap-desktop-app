import type { BatchAccountRow } from '@shared/createAccountBatch'

import { shuffle } from '@renderer/lib/utils'

interface Group {
  key: string
  items: BatchAccountRow[]
}

const mergeGroups = (groups: Group[]): BatchAccountRow[] => {
  const queues = groups.map(({ key, items }) => ({ key, items, next: 0 }))
  const total = queues.reduce((sum, { items }) => sum + items.length, 0)
  const result: BatchAccountRow[] = []
  let lastKey: string | null = null

  while (result.length < total) {
    const open = queues.filter(({ items, next }) => next < items.length)
    const others = open.filter(({ key }) => key !== lastKey)
    const candidates = others.length ? others : open
    const most = Math.max(...candidates.map(({ items, next }) => items.length - next))
    const [picked] = shuffle(candidates.filter(({ items, next }) => items.length - next === most))
    result.push(picked.items[picked.next++])
    lastKey = picked.key
  }
  return result
}

export const interleaveMembers = (members: BatchAccountRow[], depth = 0): BatchAccountRow[] => {
  const groups = new Map<string, BatchAccountRow[]>()
  members.forEach((member) => {
    const key = member.id.split('/')[depth] ?? ''
    const group = groups.get(key)
    if (group) group.push(member)
    else groups.set(key, [member])
  })
  if (groups.size === members.length) return shuffle(members)
  return mergeGroups(
    [...groups].map(([key, items]) => ({ key, items: interleaveMembers(items, depth + 1) }))
  )
}
