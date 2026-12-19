import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { loadFlags } from './incident/flags';
import './styles.css';

void loadFlags(); // the product reads its switchable defects once at start
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
