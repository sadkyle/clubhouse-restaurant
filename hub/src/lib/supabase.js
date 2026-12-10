import { createClient } from '@supabase/supabase-js'

export const SB_URL = 'https://rwwequdlmndyitlsyhjb.supabase.co'
export const SB_KEY = 'sb_publishable_d_xblB57nnyjJkdNSCcjGQ_mqXH0tfI'

// One session for the whole hub (shell, Reservations, Floor Plans gate), kept in localStorage on this origin.
export const sb = createClient(SB_URL, SB_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } })
export const res = sb.schema('reservations')
export const fp = sb.schema('floorplans')
export const shell = sb.schema('shell')

export async function must(q) {
  const { data, error } = await q
  if (error) throw new Error(error.message)
  return data
}

// Members live in the shared club schema (every tool reads the same list).
export const members = () => sb.schema('club').from('members')
