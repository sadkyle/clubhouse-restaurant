// Packet email to the distribution list. Built in, switched off: callers only reach this when
// Function Sheets settings has emailPackets on, and the packet-send function is not deployed yet.
import { sb } from '../lib/supabase.js'

// week: the Monday. eventId + day: send just that updated sheet instead of the whole packet.
export async function emailPacket({ week, eventId, day }) {
  const { error } = await sb.functions.invoke('packet-send', { body: { week, eventId: eventId || null, day: day || null } })
  if (error) throw new Error(error.message || 'Could not send.')
}
