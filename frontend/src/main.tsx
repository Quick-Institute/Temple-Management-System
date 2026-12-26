import {StrictMode} from 'react'
import {createRoot} from 'react-dom/client'
import {BrowserRouter} from 'react-router-dom'
import App from './App.tsx'
import i18n, {setLanguage, storedLanguage} from './i18n.ts'
import './index.css'
import {loadPublicSettings} from './services/platformPublic'
import {applyPasswordPolicy} from './components/PasswordRules'

createRoot(document.getElementById('root')!).render(
    <StrictMode>
        <BrowserRouter>
            <App/>
        </BrowserRouter>
    </StrictMode>,
)

/*
 * The platform settings a signed-out page needs, read once and applied here.
 *
 * It deliberately runs after the first paint: a slow or unreachable settings route must never hold
 * the sign-in screen back. Until it answers the bundle's own values apply, and they are the same
 * ones a fresh deployment ships with.
 *
 *   password rules   the register and reset checklists follow the platform, not the build
 *   language         only when this browser has never chosen one - a person's own choice wins
 */
void loadPublicSettings().then((settings) => {
    applyPasswordPolicy(settings.passwordPolicy)
    if (!storedLanguage() && settings.defaultLanguage !== i18n.resolvedLanguage) {
        setLanguage(settings.defaultLanguage, false)
    }
})