import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { WindowRoot } from "./app/WindowRoot";
import { I18nProvider } from "./shared/i18n";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <I18nProvider><WindowRoot /></I18nProvider>
  </StrictMode>
);
