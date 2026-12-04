import { useEffect } from 'react'
import { useAccess, canUse, signOut } from '../lib/access.js'
import { SignIn } from './SignIn.jsx'

// Wraps a tool. Shows the sign-in (PIN first for Reservations) when the tool needs a login,
// sends signed-in people without the tool back home, and hands the tool its access.
export function Gate({ tool, children }) {
  const acc = useAccess()
  const allowed = !acc.loading && canUse(acc.me, acc.tools, tool)
  const blocked = !acc.loading && !allowed && acc.session
  useEffect(() => { if (blocked) window.location.replace('/') }, [blocked])
  if (acc.loading || blocked) return <div className="shell" />
  if (!allowed) return <SignIn withPin={tool === 'reservations'} onDone={() => acc.reload()} />
  return children(accessFor(acc))
}

// What the tool sees. Owner and managers run it as managers (the owner keeps the Test as switch).
// The host stand PIN runs it at the most basic level. With the login off, anyone gets full access.
function accessFor({ me, session }) {
  const base = { signedIn: !!session, name: me?.name || '', signOut: async () => { await signOut(); window.location.assign('/') } }
  if (me?.role === 'owner') return { ...base, role: null, canTest: true }
  if (me?.role === 'staff') return { ...base, role: 'open', canTest: false, name: 'Host stand' }
  if (me?.role === 'manager') return { ...base, role: 'manager', canTest: false }
  return { ...base, role: 'manager', canTest: false, name: base.name || 'Open access' }
}
