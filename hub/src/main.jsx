import React from 'react'
import { createRoot } from 'react-dom/client'
import './theme.css'
import './shell/shell.css'
import App from './App.jsx'
import { Gate } from './shell/Gate.jsx'
createRoot(document.getElementById('root')).render(<Gate tool="reservations">{access => <App access={access} />}</Gate>)
