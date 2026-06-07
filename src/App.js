import React, { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import ReactMarkdown from 'react-markdown';
import { GoogleOAuthProvider, GoogleLogin } from '@react-oauth/google';

function App() {
  // Session States
  const [token, setToken] = useState(localStorage.getItem('token') || '');
  const [userEmail, setUserEmail] = useState(localStorage.getItem('email') || '');
  const [authMode, setAuthMode] = useState('login'); // login or signup
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');

  // Operational Content States
  const [file, setFile] = useState(null);
  const [loading, setLoading] = useState(false);
  const [notes, setNotes] = useState('');
  const [quiz, setQuiz] = useState('');
  const [numQuestions, setNumQuestions] = useState('5');
  const [currentFileName, setCurrentFileName] = useState('');
  
  // Database History Sync array
  const [historyItems, setHistoryItems] = useState([]);

  // FIXED: Wrapped in useCallback to satisfy React's strict dependency rules
  const handleLogout = useCallback(() => {
    localStorage.clear();
    setToken('');
    setUserEmail('');
    setNotes('');
    setQuiz('');
    setHistoryItems([]);
    setCurrentFileName('');
  }, []);

  // FIXED: Wrapped in useCallback to satisfy React's strict dependency rules
  const fetchHistory = useCallback(async () => {
    try {
      const res = await axios.get('http://127.0.0.1:5000/api/history', {
        headers: { Authorization: `Bearer ${token}` }
      });
      setHistoryItems(res.data);
    } catch (err) {
      console.error("Failed to load history metrics", err);
      if (err.response && err.response.status === 401) handleLogout();
    }
  }, [token, handleLogout]);

  // FIXED: Added fetchHistory to the dependency array
  useEffect(() => {
    if (token) {
      fetchHistory();
    }
  }, [token, fetchHistory]);

  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    if (!authEmail || !authPassword) return alert("Please fill all authentication inputs.");
    
    try {
      if (authMode === 'signup') {
        await axios.post('http://127.0.0.1:5000/api/signup', { email: authEmail, password: authPassword });
        alert("Registration complete! Switching to Sign In.");
        setAuthMode('login');
      } else {
        const res = await axios.post('http://127.0.0.1:5000/api/login', { email: authEmail, password: authPassword });
        localStorage.setItem('token', res.data.token);
        localStorage.setItem('email', res.data.email);
        setToken(res.data.token);
        setUserEmail(res.data.email);
        setAuthEmail('');
        setAuthPassword('');
      }
    } catch (err) {
      alert(err.response?.data?.error || "Authentication procedure faulted.");
    }
  };

  const handleGoogleSuccess = async (credentialResponse) => {
    try {
      const res = await axios.post('http://127.0.0.1:5000/api/google-login', {
        token: credentialResponse.credential
      });
      localStorage.setItem('token', res.data.token);
      localStorage.setItem('email', res.data.email);
      setToken(res.data.token);
      setUserEmail(res.data.email);
    } catch (err) {
      alert(err.response?.data?.error || "Google Authentication Failed.");
    }
  };

  const handleFileChange = (e) => {
    setFile(e.target.files[0]);
  };

  const handleUpload = async () => {
    if (!file) return alert("Please select a PDF file first!");

    const formData = new FormData();
    formData.append('file', file);
    formData.append('num_questions', numQuestions);

    setLoading(true);
    setNotes('');
    setQuiz('');

    try {
      const response = await axios.post('http://127.0.0.1:5000/api/process-pdf', formData, {
        headers: { 
          'Content-Type': 'multipart/form-data',
          'Authorization': `Bearer ${token}`
        }
      });
      setNotes(response.data.notes);
      setQuiz(response.data.quiz);
      setCurrentFileName(response.data.file_name);
      fetchHistory(); // Refresh sidebar values tracking database state
    } catch (error) {
      alert("Processing failed. Is Python active?");
    } finally {
      setLoading(false);
    }
  };

  const loadHistoryDetail = (item) => {
    setNotes(item.notes);
    setQuiz(item.quiz);
    setCurrentFileName(item.file_name);
  };

  const triggerNewSession = () => {
    setNotes('');
    setQuiz('');
    setFile(null);
    setCurrentFileName('');
  };

  // -------------------------------------------------------------------------
  // NEW: HANDLE HISTORY DELETION
  // -------------------------------------------------------------------------
  const handleDeleteHistory = async (id, e) => {
    // CRITICAL: Stop propagation so clicking delete doesn't select/open the tab
    e.stopPropagation(); 
    
    if (!window.confirm("Are you sure you want to permanently delete this study log?")) return;

    try {
      await axios.delete(`http://127.0.0.1:5000/api/history/${id}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      
      // Refresh sidebar lists
      fetchHistory();
      
      // If the currently viewed notes are the ones we just deleted, wipe the active screen
      const deletedItem = historyItems.find(item => item.id === id);
      if (deletedItem && currentFileName === deletedItem.file_name) {
        triggerNewSession();
      }
    } catch (err) {
      alert("Failed to delete history item framework.");
    }
  };

  // -------------------------------------------------------------------------
  // RENDER INTERFACE A: AUTH SCREEN
  // -------------------------------------------------------------------------
  if (!token) {
    return (
      <GoogleOAuthProvider clientId="29381793604-r7vvhhpdd2i8pr3bkkoo05ff3lclg180.apps.googleusercontent.com">
        <div style={{ minHeight: '100vh', backgroundColor: '#09090e', color: '#fff', display: 'flex', justifyContent: 'center', alignItems: 'center', fontFamily: '"Inter", system-ui' }}>
          <div style={{ background: 'rgba(20,20,30,0.7)', padding: '40px', borderRadius: '16px', width: '100%', maxWidth: '400px', border: '1px solid #2d2d44', boxShadow: '0 10px 30px rgba(0,0,0,0.5)' }}>
            <h2 style={{ textAlign: 'center', margin: '0 0 30px 0', background: 'linear-gradient(to right, #a855f7, #3b82f6)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', fontWeight: '800', fontSize: '1.8rem' }}>
              {authMode === 'login' ? 'Welcome Back' : 'Create Innovation Vault'}
            </h2>
            <form onSubmit={handleAuthSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              <input type="email" placeholder="Email Address" value={authEmail} onChange={(e) => setAuthEmail(e.target.value)} style={{ padding: '12px', borderRadius: '8px', border: '1px solid #2d2d44', backgroundColor: '#12121f', color: '#fff', fontSize: '1rem', outline: 'none' }} />
              <input type="password" placeholder="Password Access String" value={authPassword} onChange={(e) => setAuthPassword(e.target.value)} style={{ padding: '12px', borderRadius: '8px', border: '1px solid #2d2d44', backgroundColor: '#12121f', color: '#fff', fontSize: '1rem', outline: 'none' }} />
              <button type="submit" style={{ padding: '12px', borderRadius: '8px', background: 'linear-gradient(135deg, #8b5cf6, #3b82f6)', border: 'none', color: '#fff', fontWeight: 'bold', cursor: 'pointer', fontSize: '1rem' }}>
                {authMode === 'login' ? 'Access Workspace 🚀' : 'Authorize Account 🔑'}
              </button>
            </form>
            
            <div style={{ position: 'relative', margin: '25px 0', textAlign: 'center' }}>
              <hr style={{ border: 'none', borderBottom: '1px solid #2d2d44' }} />
              <span style={{ position: 'absolute', top: '-10px', left: '50%', transform: 'translateX(-50%)', backgroundColor: '#111119', padding: '0 10px', color: '#64748b', fontSize: '0.85rem' }}>OR CONTINUOUS LINKAGE</span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'center', marginTop: '20px' }}>
              <GoogleLogin
                onSuccess={handleGoogleSuccess}
                onError={() => alert('Google Login Engine Failed to Initialize')}
                theme="filled_black"
                shape="rectangular"
                text="continue_with"
              />
            </div>

            <p style={{ textAlign: 'center', color: '#94a3b8', marginTop: '25px', fontSize: '0.9rem' }}>
              {authMode === 'login' ? "New Engineer?" : "Have authorization?"} {' '}
              <span onClick={() => setAuthMode(authMode === 'login' ? 'signup' : 'login')} style={{ color: '#a855f7', cursor: 'pointer', fontWeight: 'bold', textDecoration: 'underline' }}>
                {authMode === 'login' ? 'Create Account' : 'Sign In Here'}
              </span>
            </p>
          </div>
        </div>
      </GoogleOAuthProvider>
    );
  }

  // -------------------------------------------------------------------------
  // RENDER INTERFACE B: DESKTOP WORKSPACE INTEGRATION WITH SIDEBAR
  // -------------------------------------------------------------------------
  return (
    <div style={{ height: '100vh', overflow: 'hidden', backgroundColor: '#09090e', color: '#ffffff', fontFamily: '"Inter", system-ui', display: 'flex' }}>
      
      <aside style={{ width: '280px', backgroundColor: '#0d0d15', borderRight: '1px solid #1f1f2e', display: 'flex', flexDirection: 'column', flexShrink: 0 }}>
        
        <div style={{ padding: '20px', borderBottom: '1px solid #1f1f2e' }}>
          <button onClick={triggerNewSession} style={{ width: '100%', padding: '12px', background: 'transparent', border: '1px dashed #444466', borderRadius: '8px', color: '#fff', fontWeight: '600', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px', transition: '0.3s' }}>
            <span>+</span> Create New Notes 
          </button>
        </div>

        {/* UPDATED: Dynamic Navigation History Loop with Delete Button */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '15px 10px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <span style={{ fontSize: '0.75rem', fontWeight: 'bold', color: '#4b5563', paddingLeft: '10px', textTransform: 'uppercase', letterSpacing: '1px' }}>Stored Notes History</span>
          {historyItems.length === 0 ? (
            <p style={{ color: '#4b5563', fontSize: '0.9rem', paddingLeft: '10px', fontStyle: 'italic' }}>No historical logs yet.</p>
          ) : (
            historyItems.map((item) => (
              <div 
                key={item.id} 
                onClick={() => loadHistoryDetail(item)}
                style={{ 
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '12px 15px', 
                  borderRadius: '8px', 
                  backgroundColor: currentFileName === item.file_name ? 'rgba(139,92,246,0.15)' : 'transparent',
                  border: currentFileName === item.file_name ? '1px solid #8b5cf6' : '1px solid transparent',
                  cursor: 'pointer', 
                  fontSize: '0.9rem', 
                  color: currentFileName === item.file_name ? '#fff' : '#94a3b8',
                  transition: '0.2s'
                }}
              >
                {/* File Title Display block */}
                <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', marginRight: '10px', flex: 1 }}>
                  📄 {item.file_name}
                </span>

                {/* DELETE BUTTON ICON */}
                <button 
                  onClick={(e) => handleDeleteHistory(item.id, e)} 
                  style={{ background: 'transparent', border: 'none', color: '#ef4444', cursor: 'pointer', padding: '2px 6px', fontSize: '1rem', opacity: 0.5, transition: '0.2s' }}
                  onMouseEnter={(e) => e.target.style.opacity = '1'}
                  onMouseLeave={(e) => e.target.style.opacity = '0.5'}
                  title="Delete Module Entry"
                >
                  🗑️
                </button>
              </div>
            ))
          )}
        </div>

        <div style={{ padding: '20px', borderTop: '1px solid #1f1f2e', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ fontSize: '0.85rem', color: '#a855f7', overflow: 'hidden', textOverflow: 'ellipsis' }}>👤 {userEmail}</div>
          <button onClick={handleLogout} style={{ padding: '8px', width: '100%', backgroundColor: 'rgba(239,68,68,0.1)', color: '#ef4444', border: '1px solid rgba(239,68,68,0.2)', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold' }}>
            Disconnect System
          </button>
        </div>
      </aside>

      <main style={{ flex: 1, padding: '40px 50px', overflowY: 'auto' }}>
        
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '40px' }}>
          <span style={{ fontWeight: 'bold', fontSize: '1.1rem', letterSpacing: '1px', textTransform: 'uppercase', color: '#64748b' }}>System Core Engine v2.5</span>
          <div style={{ width: '30px', height: '30px', borderRadius: '50%', background: 'linear-gradient(135deg, #a855f7, #3b82f6)' }}></div>
        </div>

        <div style={{ textAlign: 'center', marginBottom: '50px' }}>
          <h1 style={{ fontSize: '3.5rem', fontWeight: '800', margin: '0 0 10px 0', background: 'linear-gradient(to right, #ffffff, #a855f7, #3b82f6)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
            {currentFileName ? 'Reviewing Stored Notes' : "AI Study Assistant"}
          </h1>
          <p style={{ color: '#94a3b8', fontSize: '1rem', maxWidth: '600px', margin: '0 auto' }}>
            {currentFileName ? `Current Notes File: ${currentFileName}` : "Upload your lecture slides or textbooks. I will build innovative study notes and scale your knowledge with custom practice quizzes."}
          </p>
        </div>

        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '20px', marginBottom: '50px', flexWrap: 'wrap' }}>
          <label style={{ cursor: 'pointer', padding: '12px 25px', backgroundColor: 'rgba(255,255,255,0.05)', borderRadius: '8px', border: '1px solid #2d2d44', color: '#cbd5e1', display: 'flex', alignItems: 'center' }}>
            {file ? `📄 ${file.name}` : '📁 Upload PDF'}
            <input type="file" accept="application/pdf" onChange={handleFileChange} style={{ display: 'none' }} />
          </label>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span style={{ color: '#94a3b8', fontSize: '0.95rem' }}>MCQ Target Grid:</span>
            <select value={numQuestions} onChange={(e) => setNumQuestions(e.target.value)} style={{ padding: '12px 20px', backgroundColor: '#12121f', color: '#ffffff', border: '1px solid #2d2d44', borderRadius: '8px', cursor: 'pointer', outline: 'none' }}>
              <option value="3">3 Questions</option>
              <option value="5">5 Questions</option>
              <option value="10">10 Questions</option>
              <option value="15">15 Questions</option>
              <option value="20">20 Questions</option>
              <option value="25">25 Questions</option>
              <option value="30">30 Questions</option>
            </select>
          </div>

          <button onClick={handleUpload} disabled={loading} style={{ padding: '12px 35px', background: 'linear-gradient(135deg, #8b5cf6, #3b82f6)', color: 'white', border: 'none', borderRadius: '8px', fontWeight: 'bold', cursor: loading ? 'not-allowed' : 'pointer', opacity: loading ? 0.7 : 1, boxShadow: '0 4px 15px rgba(139, 92, 246, 0.4)' }}>
            {loading ? 'Synthesizing Architecture...' : "Let's Build Together 🚀"}
          </button>
        </div>

        {(notes || quiz) && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '40px' }}>
            
            <div style={{ backgroundColor: 'rgba(20, 20, 30, 0.6)', backdropFilter: 'blur(10px)', border: '1px solid #2d2d44', borderRadius: '16px', padding: '40px', boxShadow: '0 10px 40px rgba(0,0,0,0.5)' }}>
              <h2 style={{ color: '#a855f7', marginTop: 0, borderBottom: '1px solid #2d2d44', paddingBottom: '15px', display: 'flex', alignItems: 'center', gap: '10px' }}>
                📝 Compiled Structural Notes
              </h2>
              <div style={{ lineHeight: '1.8', color: '#cbd5e1', fontSize: '1.05rem' }}>
                <ReactMarkdown>{notes}</ReactMarkdown>
              </div>
            </div>

            <div style={{ backgroundColor: 'rgba(20, 20, 30, 0.6)', backdropFilter: 'blur(10px)', border: '1px solid #2d2d44', borderRadius: '16px', padding: '40px', boxShadow: '0 10px 40px rgba(0,0,0,0.5)' }}>
              <h2 style={{ color: '#3b82f6', marginTop: 0, borderBottom: '1px solid #2d2d44', paddingBottom: '15px', display: 'flex', alignItems: 'center', gap: '10px' }}>
                ❓ Practice Evaluation Assessment
              </h2>
              <div style={{ lineHeight: '1.8', color: '#cbd5e1', fontSize: '1.05rem' }}>
                <ReactMarkdown>{quiz}</ReactMarkdown>
              </div>
            </div>

          </div>
        )}
      </main>
    </div>
  );
}

export default App;