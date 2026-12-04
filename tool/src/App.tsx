import { useEffect } from 'react';
import { HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import Layout from './components/Layout';
import ErrorBoundary from './components/ErrorBoundary';
import { useStore } from './data/store';
import Home from './routes/Home';
import ClassesView from './routes/Grades/ClassesView';
import ClassOverview from './routes/Grades/ClassOverview';
import QuickEntryWizard from './routes/Grades/QuickEntryWizard';
import StudentDetail from './routes/Grades/StudentDetail';
import ClassStats from './routes/Grades/ClassStats';
import WebUntisTransfer from './routes/Grades/WebUntisTransfer';
import WebUntisCode from './routes/Grades/WebUntisCode';
import QuartalAbschluss from './routes/Grades/QuartalAbschluss';
import ZeugnisAbschluss from './routes/Grades/ZeugnisAbschluss';
import WebUntisImport from './routes/Grades/WebUntisImport';
import WebUntisKlassen from './routes/Grades/WebUntisKlassen';
import SomiArten from './routes/Grades/SomiArten';
import ExamPlanner from './routes/Exams/ExamPlanner';
import FeierabendCheck from './routes/Feierabend/FeierabendCheck';
import TodosView from './routes/Todos/TodosView';
import DriveSyncSettings from './routes/Settings/DriveSync';
import Klassenlehrer from './routes/Klassenlehrer';

function AppRoutes() {
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/klassenlehrer" element={<Klassenlehrer />} />
        <Route path="/grades" element={<ClassesView />} />
        <Route path="/grades/import" element={<WebUntisImport />} />
        <Route path="/grades/webuntis-klassen" element={<WebUntisKlassen />} />
        <Route path="/grades/:classId" element={<ClassOverview />} />
        <Route path="/grades/:classId/quick-somi" element={<QuickEntryWizard type="somi" />} />
        <Route path="/grades/:classId/add-exam" element={<QuickEntryWizard type="exam" />} />
        <Route path="/grades/:classId/student/:studentId" element={<StudentDetail />} />
        <Route path="/grades/:classId/stats" element={<ClassStats />} />
        <Route path="/grades/:classId/somi" element={<SomiArten />} />
        <Route path="/grades/:classId/webuntis" element={<WebUntisTransfer />} />
        <Route path="/grades/:classId/webuntis-code" element={<WebUntisCode />} />
        <Route path="/grades/:classId/quartal" element={<QuartalAbschluss />} />
        <Route path="/grades/:classId/zeugnis" element={<ZeugnisAbschluss />} />
        <Route path="/exams" element={<ExamPlanner />} />
        <Route path="/feierabend" element={<FeierabendCheck />} />
        <Route path="/todos" element={<TodosView />} />
        <Route path="/settings" element={<DriveSyncSettings />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}

export default function App() {
  const { init, loading } = useStore();

  useEffect(() => { init(); }, [init]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-stone-400 text-sm">Lädt…</div>
      </div>
    );
  }

  return (
    <HashRouter>
      <ErrorBoundary>
        <AppRoutes />
      </ErrorBoundary>
    </HashRouter>
  );
}
