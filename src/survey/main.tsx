import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import Survey from './Survey';
import './standalone.css';
createRoot(document.getElementById('root')!).render(<StrictMode><Survey /></StrictMode>);
