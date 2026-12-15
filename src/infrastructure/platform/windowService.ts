import { invoke } from "@tauri-apps/api/core";
import {
  LogicalPosition,
  LogicalSize,
  availableMonitors,
  getCurrentWindow
} from "@tauri-apps/api/window";
import {
  windowStateRepository,
  type WindowState
} from "../database/windowStateRepository";

const DEFAULT_WIDGET: WindowState = {
  label: "widget",
  x: null,
  y: null,
  width: 340,
  height: 280,
  alwaysOnTop: true
};

export const windowService = {
  async openMain(): Promise<void> {
    await invoke("show_main_window");
  },

  async showWidget(): Promise<void> {
    await invoke("show_widget_window");
  },

  async hideWidget(): Promise<void> {
    await getCurrentWindow().hide();
  },

  async startDragging(): Promise<void> {
    await getCurrentWindow().startDragging();
  },

  async restoreWidget(): Promise<WindowState> {
    const state = (await windowStateRepository.get("widget")) ?? DEFAULT_WIDGET;
    const current = getCurrentWindow();
    await current.setSize(new LogicalSize(state.width, state.height));
    if (state.x !== null && state.y !== null) {
      const monitors = await availableMonitors();
      const visible = monitors.some((monitor) => {
        const left = monitor.position.x / monitor.scaleFactor;
        const top = monitor.position.y / monitor.scaleFactor;
        const right = left + monitor.size.width / monitor.scaleFactor;
        const bottom = top + monitor.size.height / monitor.scaleFactor;
        return (
          state.x! < right - 60 &&
          state.x! + state.width > left + 60 &&
          state.y! < bottom - 40 &&
          state.y! + state.height > top + 40
        );
      });
      if (visible) {
        await current.setPosition(new LogicalPosition(state.x, state.y));
      } else if (monitors[0]) {
        const monitor = monitors[0];
        const left = monitor.position.x / monitor.scaleFactor;
        const top = monitor.position.y / monitor.scaleFactor;
        const width = monitor.size.width / monitor.scaleFactor;
        const height = monitor.size.height / monitor.scaleFactor;
        await current.setPosition(
          new LogicalPosition(
            Math.round(left + (width - state.width) / 2),
            Math.round(top + (height - state.height) / 2)
          )
        );
      }
    }
    await current.setAlwaysOnTop(state.alwaysOnTop);
    return state;
  },

  async setWidgetAlwaysOnTop(value: boolean): Promise<void> {
    const current = getCurrentWindow();
    await current.setAlwaysOnTop(value);
    const state = (await windowStateRepository.get("widget")) ?? DEFAULT_WIDGET;
    await windowStateRepository.save({ ...state, alwaysOnTop: value });
  },

  async watchWidgetState(alwaysOnTop: () => boolean, report: (cause: unknown) => void): Promise<() => void> {
    const current = getCurrentWindow();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let active = true;
    const save = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void persist().catch(report), 350);
    };
    const persist = async () => {
      const [position, size] = await Promise.all([
        current.outerPosition(),
        current.innerSize()
      ]);
      const scale = await current.scaleFactor();
      if (!active) return;
      await windowStateRepository.save({
        label: "widget",
        x: Math.round(position.x / scale),
        y: Math.round(position.y / scale),
        width: Math.round(size.width / scale),
        height: Math.round(size.height / scale),
        alwaysOnTop: alwaysOnTop()
      });
    };
    const unlistenMoved = await current.onMoved(save);
    let unlistenResized: (() => void) | undefined;
    const stop = () => {
      active = false;
      if (timer) clearTimeout(timer);
      unlistenMoved();
      unlistenResized?.();
    };
    try {
      unlistenResized = await current.onResized(save);
      return stop;
    } catch (cause) {
      stop();
      throw cause;
    }
  }
};
