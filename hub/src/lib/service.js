import { toMin, nowMin, today } from './time.js'

// Permission tiers. Open tablet and service staff run service; booking adds reservations; managers run settings.
export const ROLES = [
  { key: 'open', label: 'Open tablet' },
  { key: 'service', label: 'Service staff' },
  { key: 'booking', label: 'Booking staff' },
  { key: 'manager', label: 'Manager' },
]
const RANK = { open: 0, service: 0, booking: 1, manager: 2 }
export const can = (role, what) => {
  const need = { book: 1, editPeople: 2, personal: 2, settings: 2, override: 2, rooms: 2, servers: 2 }[what] ?? 0
  return RANK[role] >= need
}

export const VIEWS = [
  { key: 'host', label: 'Host' },
  { key: 'kitchen', label: 'Kitchen / Busser' },
  { key: 'somm', label: 'Somm / Manager' },
]

export const STATUS_LABEL = { open: 'Open', reserved: 'Reserved', sat: 'Sat', dirty: 'Dirty', blocked: 'Blocked', partial: 'Partially sat', seated: 'Seated', finished: 'Finished', cancelled: 'Cancelled', no_show: 'No show', waitlist: 'Waitlist' }

export const FLAGS = {
  bread: { label: 'Bread and amuse', who: 'kitchen' },
  wine: { label: 'Wine service requested', who: 'somm' },
  touch: { label: 'Table touch requested', who: 'somm' },
}

// What a table shows on the floor for a service.
export function tableStatus(room, table, ctx) {
  const { reservations, tableState, roomOpen, meal, date } = ctx
  const ts = tableState.find(s => s.room === room && s.table_id === table && s.meal === meal)
  if (!roomOpen || ts?.status === 'blocked') return { status: 'blocked', ts }
  const here = reservations.filter(r => r.meal === meal && r.room === room && r.tables.includes(table))
  const seated = here.find(r => r.status === 'seated' || r.status === 'partial')
  if (seated) return { status: 'sat', res: seated, ts }
  if (ts?.status === 'dirty') return { status: 'dirty', ts }
  const upcoming = here.filter(r => r.status === 'reserved').sort((a, b) => toMin(a.time) - toMin(b.time))
  if (upcoming.length) {
    const next = upcoming.find(r => date !== today() || toMin(r.time) >= nowMin() - 30) || upcoming[0]
    return { status: 'reserved', res: next, upcoming, ts }
  }
  return { status: 'open', ts }
}

export const resLabel = r => r.name || 'Guest'
