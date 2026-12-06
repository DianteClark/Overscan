import React, { useCallback } from "react";
import { SingleValue } from "react-select";
import l10n from "shared/lib/lang/l10n";
import { CardAnchor, CardHeading } from "ui/cards/Card";
import { SearchableCard } from "ui/cards/SearchableCard";
import { SearchableSettingRow } from "ui/form/SearchableSettingRow";
import { SettingRowInput, SettingRowLabel } from "ui/form/SettingRow";
import { Select } from "ui/form/Select";
import { NumberInput } from "ui/form/NumberInput";
import settingsActions from "store/features/settings/settingsActions";
import { useAppDispatch, useAppSelector } from "store/hooks";
import {
  getPlatformProfile,
  MAX_SCREEN_SIZE,
  MIN_SCREEN_SIZE,
  platformProfileIds,
  platformProfiles,
  type PlatformProfileId,
} from "shared/lib/profiles";

interface SettingsSectionPlatformProps {
  searchTerm: string;
}

interface ProfileOption {
  value: PlatformProfileId;
  label: string;
}

const profileOptions: ProfileOption[] = platformProfileIds.map((id) => ({
  value: id,
  label: platformProfiles[id].name,
}));

export const SettingsSectionPlatform = ({
  searchTerm,
}: SettingsSectionPlatformProps) => {
  const dispatch = useAppDispatch();

  const platformProfile = useAppSelector(
    (state) => state.project.present.settings.platformProfile,
  );
  const screenWidth = useAppSelector(
    (state) => state.project.present.settings.overscanScreenWidth,
  );
  const screenHeight = useAppSelector(
    (state) => state.project.present.settings.overscanScreenHeight,
  );

  const profile = getPlatformProfile(platformProfile);
  const currentValue =
    profileOptions.find((option) => option.value === profile.id) ||
    profileOptions[0];

  const onChangeProfile = useCallback(
    (newValue: SingleValue<ProfileOption>) => {
      if (newValue) {
        dispatch(
          settingsActions.editSettings({ platformProfile: newValue.value }),
        );
      }
    },
    [dispatch],
  );

  const onChangeSize = useCallback(
    (key: "overscanScreenWidth" | "overscanScreenHeight") =>
      (e: React.ChangeEvent<HTMLInputElement>) => {
        const value = parseInt(e.currentTarget.value, 10);
        if (!isNaN(value)) {
          dispatch(
            settingsActions.editSettings({
              [key]: Math.max(
                MIN_SCREEN_SIZE,
                Math.min(MAX_SCREEN_SIZE, value),
              ),
            }),
          );
        }
      },
    [dispatch],
  );

  return (
    <SearchableCard
      searchTerm={searchTerm}
      searchMatches={[
        l10n("SETTINGS_PLATFORM"),
        l10n("FIELD_PLATFORM_PROFILE"),
        l10n("FIELD_SCREEN_RESOLUTION"),
      ]}
    >
      <CardAnchor id="settingsPlatform" />
      <CardHeading>{l10n("SETTINGS_PLATFORM")}</CardHeading>

      <SearchableSettingRow
        searchTerm={searchTerm}
        searchMatches={[l10n("FIELD_PLATFORM_PROFILE")]}
      >
        <SettingRowLabel>{l10n("FIELD_PLATFORM_PROFILE")}</SettingRowLabel>
        <SettingRowInput>
          <Select
            value={currentValue}
            options={profileOptions}
            onChange={onChangeProfile}
          />
          <p style={{ fontSize: 11, opacity: 0.8 }}>{profile.description}</p>
        </SettingRowInput>
      </SearchableSettingRow>

      {profile.screen.resizable && (
        <SearchableSettingRow
          searchTerm={searchTerm}
          searchMatches={[l10n("FIELD_SCREEN_RESOLUTION")]}
        >
          <SettingRowLabel>{l10n("FIELD_SCREEN_RESOLUTION")}</SettingRowLabel>
          <SettingRowInput>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <NumberInput
                id="overscanScreenWidth"
                min={MIN_SCREEN_SIZE}
                max={MAX_SCREEN_SIZE}
                value={screenWidth}
                onChange={onChangeSize("overscanScreenWidth")}
              />
              ×
              <NumberInput
                id="overscanScreenHeight"
                min={MIN_SCREEN_SIZE}
                max={MAX_SCREEN_SIZE}
                value={screenHeight}
                onChange={onChangeSize("overscanScreenHeight")}
              />
            </div>
          </SettingRowInput>
        </SearchableSettingRow>
      )}
    </SearchableCard>
  );
};
