import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import './styles.css';
import { installTheme } from './utils/theme.js';
import { installFormulaBoxes } from './utils/formula.js';
import { installPrintFit } from './utils/printFit.js';

installTheme();   // light or dark, before anything is drawn
installFormulaBoxes();
installPrintFit();   // every screen printed fits the paper (not a receipt with its own page)

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>
);
