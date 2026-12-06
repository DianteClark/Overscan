import React, { FC } from "react";
import styled, { css } from "styled-components";
import {
  platformProfileIds,
  platformProfiles,
  type PlatformProfileId,
} from "shared/lib/profiles";

interface PlatformProfileSelectProps {
  name: string;
  value: PlatformProfileId;
  disabled?: boolean;
  onChange: (newValue: PlatformProfileId) => void;
}

const Options = styled.div`
  display: flex;
  flex-direction: row;
  width: 100%;
  gap: 8px;
`;

const Option = styled.button<{ $selected: boolean }>`
  flex: 1 1 0;
  min-width: 0;
  text-align: left;
  padding: 8px 10px;
  border-radius: ${(props) => props.theme.borderRadius}px;
  border: 2px solid ${(props) => props.theme.colors.input.border};
  background: ${(props) => props.theme.colors.input.background};
  color: ${(props) => props.theme.colors.text};
  cursor: pointer;
  font-size: 11px;
  line-height: 1.3;

  &:focus {
    outline: none;
    box-shadow: 0 0 0px 3px ${(props) => props.theme.colors.highlight};
  }

  &:disabled {
    cursor: not-allowed;
    opacity: 0.5;
  }

  ${(props) =>
    props.$selected &&
    css`
      border-color: ${props.theme.colors.highlight};
    `}
`;

const OptionName = styled.div`
  font-weight: bold;
  font-size: 12px;
  margin-bottom: 3px;
`;

const OptionSize = styled.div`
  opacity: 0.7;
  margin-bottom: 3px;
`;

const Description = styled.div`
  font-size: 11px;
  margin-top: 6px;
  opacity: 0.8;
`;

export const PlatformProfileSelect: FC<PlatformProfileSelectProps> = ({
  name,
  value,
  disabled,
  onChange,
}) => {
  const selected = platformProfiles[value];
  return (
    <div>
      <Options role="radiogroup" aria-label={name}>
        {platformProfileIds.map((id) => {
          const profile = platformProfiles[id];
          return (
            <Option
              key={id}
              type="button"
              role="radio"
              aria-checked={id === value}
              $selected={id === value}
              disabled={disabled}
              onClick={() => onChange(id)}
            >
              <OptionName>{profile.name}</OptionName>
              <OptionSize>
                {profile.screen.resizable
                  ? "Any resolution"
                  : `${profile.screen.width}×${profile.screen.height}`}
              </OptionSize>
            </Option>
          );
        })}
      </Options>
      <Description>{selected.description}</Description>
    </div>
  );
};
