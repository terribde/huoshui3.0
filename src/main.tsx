import {lazy, Suspense, StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
const isSurvey = /^\/survey\/?$/.test(window.location.pathname);
const App = lazy(() => isSurvey ? import('./survey/Survey') : import('./App.tsx'));
import './index.css';
import { startVisitTracking } from './lib/analytics';

if (!isSurvey) startVisitTracking();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense fallback={null}>
      <App />
    </Suspense>
  </StrictMode>,
);
