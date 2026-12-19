import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { CockpitPage } from './pages/CockpitPage';
import { JoinPage } from './pages/JoinPage';
import { ReviewPage } from './pages/ReviewPage';
import { RoomPage } from './pages/RoomPage';
import { StartPage } from './pages/StartPage';

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<StartPage />} />
        <Route path="/i/:id" element={<JoinPage />} />
        <Route path="/room/:id" element={<RoomPage />} />
        <Route path="/review/:id" element={<ReviewPage />} />
        <Route path="/cockpit" element={<CockpitPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
