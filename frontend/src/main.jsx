import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import OwnerRates from './pages/OwnerRates.jsx';
import './styles.css';
import { installTheme } from './utils/theme.js';
import { installFormulaBoxes } from './utils/formula.js';
import { installPrintFit } from './utils/printFit.js';

installTheme();   // light or dark, before anything is drawn
installFormulaBoxes();
installPrintFit();   // every screen printed fits the paper (not the bill or the Patti)

// The owner's Patti rate link (/owner/rates/<secret>): its own page, no sign-in and no menus.
const owner = /^\/owner\/rates\/([^/]+)\/?$/.exec(window.location.pathname);

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    {owner ? <OwnerRates token={decodeURIComponent(owner[1])} /> : <BrowserRouter>
      <App />
    </BrowserRouter>}
  </React.StrictMode>
);
