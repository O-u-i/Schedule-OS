import { settingsRepository } from "../../infrastructure/database/settingsRepository";
import { publishDataChanged } from "../../infrastructure/events/dataChangeBus";

const ANIMATION_KEY = "animations_enabled";

export const settingsService = {
  getAnimationsEnabled: () => settingsRepository.getBoolean(ANIMATION_KEY, true),
  async setAnimationsEnabled(value: boolean): Promise<void> {
    await settingsRepository.setBoolean(ANIMATION_KEY, value);
    await publishDataChanged("settings");
  }
};
