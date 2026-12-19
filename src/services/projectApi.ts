import type {MediaAsset} from '../types/media';
import type {ProjectFile} from '../types/projectFile';

export interface ProjectSummaryDto {
  projectId: string;
  name: string;
  updatedAt: string;
  createdAt: string;
  width: number;
  height: number;
  fps: number;
  durationInFrames: number;
  assetCount: number;
  missingAssetCount: number;
  clipCount: number;
  hasProjectFile: boolean;
}

export interface LoadedProjectDto {
  project: ProjectFile;
  missingAssets: MediaAsset[];
  warnings: string[];
}

async function parseError(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as {error?: string};
    if (data?.error) return data.error;
  } catch {
    // Ignore parse error
  }
  return `${fallback} (HTTP ${res.status})`;
}

export async function fetchProjects(): Promise<ProjectSummaryDto[]> {
  const res = await fetch('/api/projects');
  if (!res.ok) {
    throw new Error(await parseError(res, 'Failed to list projects'));
  }
  const data = (await res.json()) as {projects: ProjectSummaryDto[]};
  return data.projects ?? [];
}

export async function fetchProject(projectId: string): Promise<LoadedProjectDto> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}`);
  if (!res.ok) {
    throw new Error(await parseError(res, 'Failed to open project'));
  }
  return (await res.json()) as LoadedProjectDto;
}

export async function saveProjectToServer(
  projectId: string,
  project: ProjectFile,
): Promise<ProjectFile> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}`, {
    method: 'PUT',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({project}),
  });
  if (!res.ok) {
    throw new Error(await parseError(res, 'Failed to save project'));
  }
  const data = (await res.json()) as {project: ProjectFile};
  return data.project;
}

export async function saveProjectAsOnServer(options: {
  sourceProjectId: string;
  targetProjectId: string;
  name: string;
  project: ProjectFile;
}): Promise<LoadedProjectDto> {
  const res = await fetch(
    `/api/projects/${encodeURIComponent(options.sourceProjectId)}/save-as`,
    {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        targetProjectId: options.targetProjectId,
        name: options.name,
        project: options.project,
      }),
    },
  );
  if (!res.ok) {
    throw new Error(await parseError(res, 'Failed to save project copy'));
  }
  return (await res.json()) as LoadedProjectDto;
}

export async function duplicateProjectOnServer(options: {
  sourceProjectId: string;
  targetProjectId: string;
  name?: string;
}): Promise<LoadedProjectDto> {
  const res = await fetch(
    `/api/projects/${encodeURIComponent(options.sourceProjectId)}/duplicate`,
    {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        targetProjectId: options.targetProjectId,
        name: options.name,
      }),
    },
  );
  if (!res.ok) {
    throw new Error(await parseError(res, 'Failed to duplicate project'));
  }
  return (await res.json()) as LoadedProjectDto;
}

export async function deleteProjectOnServer(projectId: string): Promise<void> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    throw new Error(await parseError(res, 'Failed to delete project'));
  }
}

export function slugifyProjectId(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return slug || `project-${Date.now().toString(36)}`;
}
