import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import App from './app/App';
import ThemeProvider from './app/theme/ThemeProvider';
import { AuthProvider } from './contexts/AuthContext';
import { createQueryClient } from './api/queryClient';
import { ToastProvider, TooltipProvider } from './design-system';
// LEGACY first, design system second: on a shared class name the new rules win.
import './index.css';
import './design-system/styles.css';

// "/" in dev and the nginx image, "/ui" when FastAPI serves the build.
const basename = (import.meta.env.BASE_URL || '/').replace(/\/$/, '') || '/';
const queryClient = createQueryClient();

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter basename={basename}>
          <AuthProvider>
            <TooltipProvider delayDuration={300}>
              <ToastProvider>
                <App />
              </ToastProvider>
            </TooltipProvider>
          </AuthProvider>
        </BrowserRouter>
      </QueryClientProvider>
    </ThemeProvider>
  </React.StrictMode>,
);
