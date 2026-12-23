import { Suspense, lazy } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import Landing from './pages/Landing/Landing';

const EditorApp = lazy(() => import('./pages/Editor/EditorApp'));

export default function App() {
  return (
    <Suspense>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/editor" element={<EditorApp />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}
