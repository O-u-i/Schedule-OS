import { describe, expect, it } from "vitest";
import capabilities from "../../src-tauri/capabilities/default.json";

describe("Tauri capabilities", () => {
  it("allows repositories to execute database writes", () => {
    expect(capabilities.permissions).toContain("sql:allow-execute");
  });
});
