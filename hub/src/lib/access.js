import { useCallback, useEffect, useState } from 'react'
import { sb, shell } from './supabase.js'

// The hub's tools, in default tile order. Paths are the URL extensions.
export const TOOLS = [
  { key: 'calendar', name: 'Club Calendar', path: '/calendar' },
  { key: 'floorplans', name: 'Floor Plans', path: '/floorplans/' },
  { key: 'reservations', name: 'Reservations', path: '/reservations/' },
  { key: 'function-sheets', name: 'Function Sheets', path: '/function-sheets' },
  { key: 'guest-rooms', name: 'Guest Rooms', path: '/guest-rooms' },
  { key: 'inventory', name: 'Inventory', path: '/inventory/' },
  { key: 'winemenu', name: 'Wine Menu', path: '/winemenu/' },
]

// Inventory app permissions (public.profiles.perms), grouped the way the inventory app shows them.
export const INV_PERMS = [
  ['Bar updates', [['view_bar_updates', 'View'], ['reply_bar_updates', 'Reply'], ['message_admins', 'Message admins'], ['post_bar_updates', 'Post updates']]],
  ['Cocktails', [['view_cocktails', 'View'], ['add_personal_cocktails', 'Add personal'], ['add_shared_cocktails', 'Add shared'], ['edit_cocktails', 'Add and edit house']]],
  ['Reference', [['view_prep', 'Prep recipes'], ['view_procedures', 'Procedures'], ['view_resources', 'Bar resources']]],
  ['Items', [['view_items', 'View'], ['edit_items', 'Edit']]],
  ['Inventory', [['count_inventory', 'Count'], ['manage_inventory', 'Manage']]],
  ['Orders', [['manage_orders', 'Manage orders and contacts']]],
]
export const INV_DEFAULT = { view_bar_updates: true, reply_bar_updates: true, message_admins: true, view_cocktails: true, add_personal_cocktails: true }

export const ROLE_LABEL = { owner: 'Owner', manager: 'Manager', public: 'Public view-only', staff: 'Host stand' }

// Session, profile (shell.users row) and the login switches.
export function useAccess() {
  const [st, setSt] = useState({ loading: true, session: null, me: null, tools: [] })
  const load = useCallback(async session => {
    const [{ data: tools }, me] = await Promise.all([
      shell.from('tools').select('key, name, login_required, sort').order('sort'),
      session ? shell.rpc('me').then(r => r.data || null) : Promise.resolve(null),
    ])
    setSt({ loading: false, session, me, tools: tools || [] })
  }, [])
  useEffect(() => {
    let live = true
    sb.auth.getSession().then(({ data }) => live && load(data.session))
    const { data: sub } = sb.auth.onAuthStateChange((ev, session) => {
      if (ev === 'SIGNED_IN' || ev === 'SIGNED_OUT' || ev === 'USER_UPDATED') live && load(session)
    })
    return () => { live = false; sub.subscription.unsubscribe() }
  }, [load])
  const reload = useCallback(async () => { const { data } = await sb.auth.getSession(); await load(data.session) }, [load])
  return { ...st, reload }
}

export const toolOpen = (tools, key) => tools.some(t => t.key === key && !t.login_required)

// Has the tool on their account (what decides tile visibility for signed-in people).
export function hasApp(me, key) {
  if (!me) return false
  if (me.role === 'owner') return true
  if (me.role === 'public' && key === 'reservations') return false
  return (me.apps || []).includes(key)
}

// Can change things in the tool: login off for it (open means full access), the owner, or a manager with it.
export function canEdit(me, tools, key) {
  if (toolOpen(tools, key)) return true
  if (!me) return false
  return me.role === 'owner' || (me.role === 'manager' && (me.apps || []).includes(key))
}

// The hub itself (home screen) and the manager dashboard are granted in apps too.
// Two or more tools always come with the hub; someone with one tool and no hub goes straight to that tool.
export const myTools = me => TOOLS.filter(t => hasApp(me, t.key))
export const hubAccess = me => !!me && (me.role === 'owner' || (me.apps || []).includes('hub') || myTools(me).length > 1)
export const dashAccess = me => !!me && (me.role === 'owner' || (me.apps || []).includes('dashboard'))

// Extra permissions that ride in apps without a tile. Each belongs to a tool.
export const PERMS = [{ key: 'package-library', name: 'Package library', tool: 'function-sheets' }]
export const hasPerm = (me, key) => !!me && (me.role === 'owner' || (me.role === 'manager' && (me.apps || []).includes(key)))

// Can open the tool right now: login is off for it, or it's on their account.
export const canUse = (me, tools, key) => toolOpen(tools, key) || hasApp(me, key)

// Tiles: signed in, the tools on the account; signed out, the open tools.
export function visibleTools({ me, session, tools }) {
  return TOOLS.filter(t => (session && me ? hasApp(me, t.key) : toolOpen(tools, t.key)))
}

export async function signOut() {
  await sb.auth.signOut()
}

// Host stand PIN: the server checks it and hands back a session for the shared host stand account.
export async function pinSignIn(pin) {
  const { data, error } = await sb.functions.invoke('shell-pin', { body: { action: 'pin', pin } })
  if (error) {
    let msg = 'Wrong PIN.'
    try { const j = await error.context.json(); if (j?.error) msg = j.error } catch { /* keep default */ }
    throw new Error(msg)
  }
  const { error: se } = await sb.auth.setSession({ access_token: data.access_token, refresh_token: data.refresh_token })
  if (se) throw new Error(se.message)
}
