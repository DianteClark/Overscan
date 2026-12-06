import os from "os";
import Path from "path";
import fs from "fs-extra";
import { applyPlatformProfileToProject } from "lib/project/createProject";

describe("applyPlatformProfileToProject", () => {
  let dir: string;

  beforeEach(async () => {
    dir = await fs.mkdtemp(Path.join(os.tmpdir(), "overscan-profile-"));
  });

  afterEach(async () => {
    await fs.remove(dir);
  });

  test("keeps existing settings and adds the profile", async () => {
    const settingsPath = Path.join(dir, "project", "settings.gbsres");
    await fs.ensureDir(Path.dirname(settingsPath));
    await fs.writeJSON(settingsPath, {
      _resourceType: "settings",
      startSceneId: "scene-1",
    });
    await applyPlatformProfileToProject(dir, "fantasy128");
    const settings = await fs.readJSON(settingsPath);
    expect(settings.startSceneId).toBe("scene-1");
    expect(settings.platformProfile).toBe("fantasy128");
    expect(settings.overscanScreenWidth).toBeUndefined();
  });

  test("resizable profiles also store a default screen size", async () => {
    await applyPlatformProfileToProject(dir, "uncapped");
    const settings = await fs.readJSON(
      Path.join(dir, "project", "settings.gbsres"),
    );
    expect(settings).toMatchObject({
      _resourceType: "settings",
      platformProfile: "uncapped",
      overscanScreenWidth: 320,
      overscanScreenHeight: 180,
    });
  });
});
