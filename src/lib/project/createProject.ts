import fs from "fs-extra";
import path from "path";
import os from "os";
import stripInvalidFilenameCharacters from "shared/lib/helpers/stripInvalidFilenameCharacters";
import { ERR_PROJECT_EXISTS, projectTemplatesRoot } from "consts";
import copy from "lib/helpers/fsCopy";
import { getGlobalPluginsPath } from "lib/pluginManager/globalPlugins";
import { Value } from "@sinclair/typebox/value";
import { ProjectMetadataResource } from "shared/lib/resources/types";
import {
  getPlatformProfile,
  isPlatformProfileId,
  type PlatformProfileId,
} from "shared/lib/profiles";

export interface CreateProjectInput {
  name: string;
  template: string;
  path: string;
  /** Overscan platform profile for the new project (defaults to template's) */
  platformProfile?: PlatformProfileId;
}

/**
 * Write the chosen platform profile into the new project's settings file,
 * keeping any settings the template already has.
 */
export const applyPlatformProfileToProject = async (
  projectPath: string,
  platformProfile: PlatformProfileId,
) => {
  const settingsPath = path.join(projectPath, "project", "settings.gbsres");
  const existing: Record<string, unknown> = fs.existsSync(settingsPath)
    ? await fs.readJSON(settingsPath)
    : { _resourceType: "settings" };
  const profile = getPlatformProfile(platformProfile);
  const next: Record<string, unknown> = {
    ...existing,
    _resourceType: "settings",
    platformProfile: profile.id,
  };
  if (profile.screen.resizable) {
    next.overscanScreenWidth = profile.screen.width;
    next.overscanScreenHeight = profile.screen.height;
  }
  await fs.ensureDir(path.dirname(settingsPath));
  await fs.writeJSON(settingsPath, next, { spaces: 2 });
};

export const shouldIgnoreTemplatePath =
  (templatePath: string) =>
  (filepath: string): boolean => {
    const relativePath = path.relative(templatePath, filepath);
    const normalizedRelativePath = relativePath.toLowerCase();
    const isRootPluginThumbnail = normalizedRelativePath === "thumbnail.png";
    const isRootPluginMetadata = normalizedRelativePath === "plugin.json";
    const isBackupPath = path.basename(normalizedRelativePath).endsWith(".bak");
    return isRootPluginThumbnail || isRootPluginMetadata || isBackupPath;
  };

const createProject = async (options: CreateProjectInput) => {
  const projectFolderName = stripInvalidFilenameCharacters(options.name);
  const projectPath = path.join(options.path, projectFolderName);
  const globalPluginsPath = getGlobalPluginsPath();
  const isPlugin = path.basename(options.template) === "project.gbsproj";
  const templatePath = isPlugin
    ? path.join(globalPluginsPath, path.dirname(options.template))
    : path.join(projectTemplatesRoot, options.template);
  const projectTmpDataPath = `${projectPath}/project.gbsproj`;
  const projectDataPath = `${projectPath}/${projectFolderName}.gbsproj`;
  const templateDataPath = path.join(templatePath, "project.gbsproj");

  const { username } = os.userInfo();

  if (fs.existsSync(projectPath)) {
    throw ERR_PROJECT_EXISTS;
  }

  const projectMetadata = (await fs.readJSON(templateDataPath)) as unknown;
  if (!Value.Check(ProjectMetadataResource, projectMetadata)) {
    throw new Error("Template project.gbsproj is invalid");
  }

  projectMetadata.name = projectFolderName;
  projectMetadata.author = username;

  await fs.ensureDir(projectPath);
  await copy(templatePath, projectPath, {
    ignore: shouldIgnoreTemplatePath(templatePath),
  });

  if (options.platformProfile && isPlatformProfileId(options.platformProfile)) {
    await applyPlatformProfileToProject(projectPath, options.platformProfile);
  }

  await fs.unlink(projectTmpDataPath);
  await fs.writeJSON(projectDataPath, projectMetadata, { spaces: 2 });
  return projectDataPath;
};

export default createProject;
