import '@fontsource-variable/archivo/wdth.css'
import '@fontsource/b612-mono/400.css'
import { inject } from '@vercel/analytics'
import { createRoot } from 'react-dom/client'
import { App } from './ui/App'
import './ui/styles.css'

inject()

createRoot(document.getElementById('root') as HTMLElement).render(<App />)
