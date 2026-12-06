import {
  checkSceneAgainstProfile,
  clampScriptNumber,
  gameboyProfile,
  getPlatformProfile,
  isEventSupportedByProfile,
  platformProfileIds,
  platformProfiles,
  resolvePlatformProfile,
  uncappedProfile,
  fantasy128Profile,
} from "shared/lib/profiles";

describe("platform profiles", () => {
  test("every listed profile is defined with a matching id", () => {
    for (const id of platformProfileIds) {
      expect(platformProfiles[id].id).toBe(id);
    }
  });

  test("unknown ids fall back to the Game Boy profile", () => {
    expect(getPlatformProfile("nope").id).toBe("gameboy");
    expect(getPlatformProfile(undefined).id).toBe("gameboy");
  });

  test("only the Game Boy profile builds ROMs", () => {
    expect(gameboyProfile.supportsRomBuild).toBe(true);
    expect(fantasy128Profile.supportsRomBuild).toBe(false);
    expect(uncappedProfile.supportsRomBuild).toBe(false);
  });

  test("fixed size profiles ignore screen overrides", () => {
    const p = resolvePlatformProfile({
      platformProfile: "gameboy",
      overscanScreenWidth: 999,
      overscanScreenHeight: 999,
    });
    expect(p.screen).toMatchObject({ width: 160, height: 144 });
  });

  test("uncapped profile uses and clamps the project screen size", () => {
    expect(
      resolvePlatformProfile({
        platformProfile: "uncapped",
        overscanScreenWidth: 640,
        overscanScreenHeight: 360,
      }).screen,
    ).toMatchObject({ width: 640, height: 360 });
    expect(
      resolvePlatformProfile({
        platformProfile: "uncapped",
        overscanScreenWidth: 1,
        overscanScreenHeight: 100000,
      }).screen,
    ).toMatchObject({ width: 64, height: 3840 });
  });

  test("Game Boy numbers wrap like signed 16 bit ints", () => {
    expect(clampScriptNumber(gameboyProfile, 32768)).toBe(-32768);
    expect(clampScriptNumber(gameboyProfile, -32769)).toBe(32767);
    expect(clampScriptNumber(gameboyProfile, 7.9)).toBe(7);
  });

  test("uncapped numbers keep fractions and large values", () => {
    expect(clampScriptNumber(uncappedProfile, 1.5)).toBe(1.5);
    expect(clampScriptNumber(uncappedProfile, 100000)).toBe(100000);
    expect(clampScriptNumber(uncappedProfile, NaN)).toBe(0);
  });

  test("hardware-only events are hidden outside Game Boy", () => {
    expect(isEventSupportedByProfile(gameboyProfile, "EVENT_GBVM_SCRIPT")).toBe(
      true,
    );
    expect(
      isEventSupportedByProfile(uncappedProfile, "EVENT_GBVM_SCRIPT"),
    ).toBe(false);
    expect(isEventSupportedByProfile(uncappedProfile, "EVENT_TEXT")).toBe(true);
  });

  test("scene limit checks", () => {
    expect(
      checkSceneAgainstProfile(gameboyProfile, {
        width: 300,
        height: 18,
        actorCount: 25,
      }).map((w) => w.key),
    ).toEqual(["sceneWidth", "actorCount"]);
    expect(
      checkSceneAgainstProfile(uncappedProfile, {
        width: 3000,
        height: 3000,
        actorCount: 500,
      }),
    ).toEqual([]);
  });
});
