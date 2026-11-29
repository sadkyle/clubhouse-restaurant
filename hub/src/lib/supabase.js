import { createClient } from '@supabase/supabase-js'

export const SB_URL = 'https://rwwequdlmndyitlsyhjb.supabase.co'
export const SB_KEY = 'sb_publishable_d_xblB57nnyjJkdNSCcjGQ_mqXH0tfI'

export const sb = createClient(SB_URL, SB_KEY, { auth: { persistSession: false } })
export const res = sb.schema('reservations')
export const fp = sb.schema('floorplans')

export async function must(q) {
  const { data, error } = await q
  if (error) throw new Error(error.message)
  return data
}
