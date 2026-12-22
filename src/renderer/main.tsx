import React from "react";
import ReactDOM from "react-dom/client";
import "./styles/tokens.css";
import "./styles/legacy-bridge.css";
import "./styles/global.css";
import "./styles/controls.css";
import App from "./App";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
