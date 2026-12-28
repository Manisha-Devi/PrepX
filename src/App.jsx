import {brand} from "./brand";
import BrandMark from "./components/BrandMark";

import React, { useEffect, useState } from 'react';
import { BrowserRouter as Router, Routes, Route, useLocation, Navigate } from 'react-router-dom';
import UploadPage from './pages/UploadPage';
import SectionSetupPage from './pages/SectionSetupPage';
import ExamPage from './pages/ExamPage';
import ResultPage from './pages/ResultPage';
import QuestionExtractorPage from './pages/QuestionExtractorPage';
import ServerDataPage from './pages/ServerDataPage';
import dataManager from './utils/dataManager';
import './App.css';
import {LoadingState} from './components/UiFeedback';
import AspirantAccount from './pages/AspirantAccount';
import BookmarksPage from './pages/BookmarksPage';
import WrongQuestionsPage from './pages/WrongQuestionsPage';
import SubmissionRecovery from './components/SubmissionRecovery';
import AspirantHome from './pages/AspirantHome';
import { aspirantToken, migrateAspirantSession } from './services/aspirantStudyApi';
import AspirantDashboard from './pages/AspirantDashboard';
import QuizHistoryPage from './pages/QuizHistoryPage';
import MockTestSetup from './pages/MockTestSetup';
import PerformanceAnalysis from './pages/PerformanceAnalysis';
import SmartRevision from './pages/SmartRevision';
import { AspirantNavigationFrame } from './components/AspirantNavigation';
import ResumeQuizPage from './pages/ResumeQuizPage';
import FullscreenControl from './components/FullscreenControl';

function HomePage() {
  const { search } = useLocation();
  const mode = new URLSearchParams(search).get("mode");
  return mode === "upload" ? <UploadPage /> : mode === "quick" || !aspirantToken() ? <ServerDataPage /> : <AspirantHome />;
}

function AspirantSectionRoute(){
  const location=useLocation(),query=new URLSearchParams(location.search);
  if(query.get("mode")==="student"){query.set("mode","aspirant");return <Navigate replace to={{pathname:location.pathname,search:"?"+query.toString(),hash:location.hash}}/>;}
  return <SectionSetupPage/>;
}

function App() {
  const [isLoading, setIsLoading] = useState(true);
  const [startupError,setStartupError]=useState(false);

  useEffect(() => {
    const initializeApp = async () => {
      try {
        console.log('Starting IndexedDB-only application...');
        
        // Initialize IndexedDB with default settings
        if(!await dataManager.initializeApp())throw new Error("Local database upgrade failed");
        await migrateAspirantSession();
        
        console.log('Application initialized successfully - using IndexedDB exclusively');
      } catch (error) {
        console.error('Error during app initialization:', error);
        setStartupError(true);
      } finally {
        setIsLoading(false);
      }
    };

    initializeApp();
  }, []);

  if(startupError)return <div className="vn-startup" role="alert" style={{minHeight:"100dvh",display:"grid",placeContent:"center",textAlign:"center",gap:12,padding:24}}><strong>Could not open saved practice data.</strong><p>Close other PrepX tabs and retry. Your saved data has not been cleared.</p><button onClick={()=>window.location.reload()}>Retry</button></div>;

  if (isLoading) {
    return (
      <div className="vn-startup" style={{ minHeight: "100dvh", display: "grid", placeContent: "center", textAlign: "center", gap: "12px" }}>
        <strong style={{ color: "#7060cb", fontSize: "1.25rem" }}><BrandMark size={40}/> {brand.name}</strong>
        <LoadingState label={`Loading ${brand.name}…`} rows={2}/>
      </div>
    );
  }

  return (
    <Router>
      <AspirantNavigationFrame>
        <SubmissionRecovery />
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/bookmarks" element={<BookmarksPage />} />
          <Route path="/wrong-questions" element={<WrongQuestionsPage />} />
          <Route path="/dashboard" element={<AspirantDashboard />} />
          <Route path="/history" element={<QuizHistoryPage />} />
          <Route path="/mock-test" element={<MockTestSetup />} />
          <Route path="/analytics" element={<PerformanceAnalysis />} />
          <Route path="/revision" element={<SmartRevision />} />
          <Route path="/resume" element={<ResumeQuizPage />} />
          {["/login","/signup","/forgot-password","/reset-password","/verify-email","/profile"].map(path => <Route key={path} path={path} element={<AspirantAccount />} />)}
          <Route path="/sections" element={<AspirantSectionRoute />} />
          <Route path="/exam" element={<ExamPage />} />
          <Route path="/result" element={<ResultPage />} />
          <Route path="/extract" element={<QuestionExtractorPage />} />
          <Route path="/server-data" element={<HomePage />} />
        </Routes>
        <FullscreenControl />
      </AspirantNavigationFrame>
    </Router>
  );
}

export default App;
