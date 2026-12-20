import { AnalysisPage } from "./pages/AnalysisPage";

function App() {
  return (
    <div className="app-shell">
      <header className="app-header">
        <h1>Blunderly</h1>
        <span className="app-subtitle">Chess analysis powered by Stockfish</span>
      </header>
      <main>
        <AnalysisPage />
      </main>
    </div>
  );
}

export default App;
