import type {MediaAsset} from '../types/media';

export interface MediaListResponse {
  projectId: string;
  assets: MediaAsset[];
  folders: string[];
  missingCount: number;
}

export interface MediaImportResponse {
  projectId: string;
  assets: MediaAsset[];
  folders?: string[];
}

export interface MediaFolderResponse {
  projectId: string;
  folder: string;
  folders: string[];
}

export interface MediaFolderDeleteResponse {
  deleted: boolean;
  folder: string;
  removedAssetIds: string[];
  folders: string[];
}

export interface MediaDeleteResponse {
  deleted: boolean;
  id: string;
  fileDeleted: boolean;
}

async function parseErrorMessage(response: Response, fallback: string): Promise<string> {
  try {
    const data = (await response.json()) as {error?: string};
    if (data && typeof data.error === 'string' && data.error.trim() !== '') {
      return data.error;
    }
  } catch {
    // Ignore JSON parse error
  }
  return `${fallback} (HTTP ${response.status})`;
}

export async function fetchMediaAssets(projectId: string): Promise<MediaListResponse> {
  const response = await fetch(`/api/media/list?projectId=${encodeURIComponent(projectId)}`);
  if (!response.ok) {
    throw new Error(await parseErrorMessage(response, 'Failed to load media library'));
  }
  const data = (await response.json()) as Partial<MediaListResponse>;
  return {
    projectId: data.projectId ?? projectId,
    assets: data.assets ?? [],
    folders: data.folders ?? [],
    missingCount: data.missingCount ?? 0,
  };
}

export async function createMediaFolderApi(
  projectId: string,
  folder: string,
): Promise<MediaFolderResponse> {
  const response = await fetch('/api/media/folders', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({projectId, folder}),
  });
  if (!response.ok) {
    throw new Error(await parseErrorMessage(response, 'Failed to create folder'));
  }
  return (await response.json()) as MediaFolderResponse;
}

export async function deleteMediaFolderApi(
  projectId: string,
  folder: string,
  deleteFiles: boolean,
): Promise<MediaFolderDeleteResponse> {
  const params = new URLSearchParams({
    projectId,
    folder,
    deleteFiles: deleteFiles ? 'true' : 'false',
  });
  const response = await fetch(`/api/media/folders?${params.toString()}`, {
    method: 'DELETE',
  });
  if (!response.ok) {
    throw new Error(await parseErrorMessage(response, 'Failed to delete folder'));
  }
  return (await response.json()) as MediaFolderDeleteResponse;
}

export async function importMediaFiles(
  projectId: string,
  files: File[],
  folder = '',
): Promise<MediaImportResponse> {
  const formData = new FormData();
  formData.append('projectId', projectId);
  if (folder) {
    formData.append('folder', folder);
  }
  for (const file of files) {
    formData.append('files', file, file.name);
  }

  const params = new URLSearchParams({projectId});
  if (folder) {
    params.set('folder', folder);
  }

  const response = await fetch(`/api/media/import?${params.toString()}`, {
    method: 'POST',
    body: formData,
  });

  if (!response.ok) {
    throw new Error(await parseErrorMessage(response, 'Failed to import media files'));
  }
  return (await response.json()) as MediaImportResponse;
}

export async function importMediaPaths(
  projectId: string,
  sourcePaths: string[],
  folder = '',
): Promise<MediaImportResponse> {
  const response = await fetch('/api/media/import', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({projectId, sourcePaths, folder}),
  });

  if (!response.ok) {
    throw new Error(await parseErrorMessage(response, 'Failed to import media paths'));
  }
  return (await response.json()) as MediaImportResponse;
}

export async function deleteMediaAsset(
  projectId: string,
  assetId: string,
  deleteFile: boolean,
): Promise<MediaDeleteResponse> {
  const params = new URLSearchParams({
    projectId,
    deleteFile: deleteFile ? 'true' : 'false',
  });
  const response = await fetch(`/api/media/${encodeURIComponent(assetId)}?${params.toString()}`, {
    method: 'DELETE',
  });

  if (!response.ok) {
    throw new Error(await parseErrorMessage(response, 'Failed to remove asset'));
  }
  return (await response.json()) as MediaDeleteResponse;
}
