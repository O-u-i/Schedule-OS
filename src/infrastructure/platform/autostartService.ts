import { disable, enable, isEnabled } from "@tauri-apps/plugin-autostart";
import { settingsRepository } from "../database/settingsRepository";
import { AppError } from "../../shared/errors";

const INITIALIZED_KEY = "autostart_initialized";

export const autostartService = {
  async getEnabled(): Promise<boolean> {
    try {
      return await isEnabled();
    } catch (error) {
      throw new AppError("无法读取开机启动状态。", error);
    }
  },

  async setEnabled(value: boolean): Promise<void> {
    try {
      if (value) await enable();
      else await disable();
      await settingsRepository.setBoolean(INITIALIZED_KEY, true);
    } catch (error) {
      throw new AppError(value ? "开启开机启动失败。" : "关闭开机启动失败。", error);
    }
  },

  async ensureDefault(): Promise<boolean> {
    const initialized = await settingsRepository.getBoolean(INITIALIZED_KEY, false);
    if (initialized) return this.getEnabled();
    await this.setEnabled(true);
    return true;
  }
};
