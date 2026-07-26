import { getCurrentWindow } from "@tauri-apps/api/window";
import { App } from "./App";
import { WidgetPage } from "../features/widget/WidgetPage";

function windowLabel(): string {
  return "__TAURI_INTERNALS__" in window ? getCurrentWindow().label : "main";
}

export function WindowRoot() {
  return windowLabel() === "widget" ? <WidgetPage /> : <App />;
}
