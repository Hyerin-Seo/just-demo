import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "katex/dist/katex.min.css";
import "@just-demo/ui/src/tokens.css";
import "@just-demo/file-explorer/src/explorer.css";
import "@just-demo/tab-layout/src/workspace.css";
import "@just-demo/editor/src/editor.css";
import "./app.css";
import "./jenni/jenni.css";
import { App } from "./app/App";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
