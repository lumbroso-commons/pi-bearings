import { describe, expect, it } from "vitest";
import piBearingsExtension, { BEARINGS_PROTOCOL_VERSION } from "../src/index.ts";

describe("pi-bearings scaffold", () => {
  it("exports protocol v1 and registers /bearings command", () => {
    expect(BEARINGS_PROTOCOL_VERSION).toBe(1);
    const registered: string[] = [];
    piBearingsExtension({
      registerCommand(name: string) {
        registered.push(name);
      },
    } as never);
    expect(registered).toEqual(["bearings"]);
  });
});
