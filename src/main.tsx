import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { WindowRoot } from "./app/WindowRoot";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <WindowRoot />
  </StrictMode>
);
