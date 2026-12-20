import '@fontsource-variable/geist'
import '@fontsource-variable/inter'
import '@fontsource-variable/jetbrains-mono'
import '@xyflow/react/dist/style.css'
import './styles.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RepoPicker } from './components/RepoPicker'
import { parseRepoParam } from './data/githubClient'

const root = createRoot(document.getElementById('root')!)

// the online build has no local server: without ?repo= it asks for one instead of loading the app
if (import.meta.env.VITE_NODIT_ONLINE === '1' && !parseRepoParam(location.search)) {
  root.render(
    <StrictMode>
      <RepoPicker />
    </StrictMode>,
  )
} else {
  void import('./App').then(({ default: App }) =>
    root.render(
      <StrictMode>
        <App />
      </StrictMode>,
    ),
  )
}
