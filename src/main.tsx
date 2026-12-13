import {lazy, Suspense, StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import './index.css';
import { startVisitTracking } from './lib/analytics';
import { isResetPasswordPath, RESET_PASSWORD_PATH } from './lib/passwordRecovery';

const { pathname, search, hash } = window.location;
const isSurvey = /^\/survey\/?$/.test(pathname);

// Recovery emails sent before this page existed redirected to the homepage.
if (pathname === '/' && new URLSearchParams(hash.slice(1)).get('type') === 'recovery') {
  window.history.replaceState(window.history.state, '', `${RESET_PASSWORD_PATH}${search}${hash}`);
}

const isResetPassword = isResetPasswordPath(window.location.pathname);
const App = isResetPassword
  ? lazy(() => import('./components/ResetPasswordPage'))
  : lazy(() => isSurvey ? import('./survey/Survey') : import('./App.tsx'));

if (!isSurvey && !isResetPassword) startVisitTracking();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense fallback={null}>
      <App />
    </Suspense>
  </StrictMode>,
);
